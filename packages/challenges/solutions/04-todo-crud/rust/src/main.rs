use std::sync::{Arc, Mutex, MutexGuard};

use axum::{
    Extension, Router,
    body::{Body, to_bytes},
    extract::{Path, Query, Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
};
use serde::Serialize;
use serde_json::{Map, Value, json};

#[derive(Serialize)]
struct Todo {
    id: u64,
    title: String,
    done: bool,
}

#[derive(Default)]
struct Store {
    todos: Vec<Todo>,
    /// The last id given out. It never goes back, so a deleted id is not used again.
    last_id: u64,
}

/// Handlers run at the same time, so the list needs a lock.
type Shared = Arc<Mutex<Store>>;

/// An error answer: the status and the message in {"error": "..."}.
struct ApiError(StatusCode, String);

type Result<T> = std::result::Result<T, ApiError>;

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        reply(self.0, &json!({ "error": self.1 }))
    }
}

fn bad_request(message: impl Into<String>) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, message.into())
}

/// Anything unexpected is logged here and told to the client as a plain 500.
fn internal(error: impl std::fmt::Display) -> ApiError {
    eprintln!("{error}");
    let message = "Internal Server Error".to_string();
    ApiError(StatusCode::INTERNAL_SERVER_ERROR, message)
}

fn reply<T: Serialize>(status: StatusCode, value: &T) -> Response {
    let content_type = [(header::CONTENT_TYPE, "application/json; charset=utf-8")];
    match serde_json::to_vec(value) {
        Ok(body) => (status, content_type, body).into_response(),
        Err(error) => internal(error).into_response(),
    }
}

/// The request body, when it was sent as JSON.
#[derive(Clone)]
struct JsonBody(Option<Value>);

/// Reads a JSON body before any route runs. Without the JSON content type there is no body.
async fn json_body(request: Request, next: Next) -> Result<Response> {
    let (mut parts, mut body) = request.into_parts();
    let is_json = parts
        .headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|kind| kind.trim().eq_ignore_ascii_case("application/json"));
    let mut value = None;
    if is_json {
        let bytes = to_bytes(body, 100 * 1024).await.map_err(internal)?;
        let invalid = || bad_request("Request body is not valid JSON");
        let parsed = if bytes.is_empty() {
            json!({})
        } else {
            serde_json::from_slice(&bytes).map_err(|_| invalid())?
        };
        if !parsed.is_object() && !parsed.is_array() {
            return Err(invalid());
        }
        value = Some(parsed);
        body = Body::empty();
    }
    parts.extensions.insert(JsonBody(value));
    Ok(next.run(Request::from_parts(parts, body)).await)
}

/// Names the type of a JSON value. A field that was not sent is "undefined".
fn kind_of(value: Option<&Value>) -> &'static str {
    match value {
        None => "undefined",
        Some(Value::Null) => "null",
        Some(Value::Bool(_)) => "boolean",
        Some(Value::Number(_)) => "number",
        Some(Value::String(_)) => "string",
        Some(Value::Array(_)) => "array",
        Some(Value::Object(_)) => "object",
    }
}

/// The fields of the request body, which must be a JSON object.
fn object(body: &JsonBody) -> Result<&Map<String, Value>> {
    body.0.as_ref().and_then(Value::as_object).ok_or_else(|| {
        let kind = kind_of(body.0.as_ref());
        bad_request(format!("Invalid input: expected object, received {kind}"))
    })
}

/// One string field.
fn text<'a>(fields: &'a Map<String, Value>, name: &str) -> Result<&'a str> {
    let value = fields.get(name);
    value.and_then(Value::as_str).ok_or_else(|| {
        let kind = kind_of(value);
        bad_request(format!(
            "{name}: Invalid input: expected string, received {kind}"
        ))
    })
}

fn check_length(name: &str, value: &str, min: usize, max: usize) -> Result<()> {
    let length = value.chars().count();
    if length < min {
        return Err(bad_request(format!(
            "{name}: Too small: expected string to have >={min} characters"
        )));
    }
    if length > max {
        return Err(bad_request(format!(
            "{name}: Too big: expected string to have <={max} characters"
        )));
    }
    Ok(())
}

/// A string field without the spaces around it, from 1 to max characters long.
fn trimmed(fields: &Map<String, Value>, name: &str, max: usize) -> Result<String> {
    let value = text(fields, name)?.trim();
    check_length(name, value, 1, max)?;
    Ok(value.to_string())
}

fn lock(store: &Shared) -> Result<MutexGuard<'_, Store>> {
    store.lock().map_err(internal)
}

fn parse_id(id: &str) -> Result<f64> {
    id.parse::<f64>()
        .ok()
        .filter(|id| id.is_finite() && id.fract() == 0.0)
        .ok_or_else(|| bad_request("id must be a whole number"))
}

/// The position of a todo in the list.
fn find_todo(store: &Store, id: f64) -> Result<usize> {
    store
        .todos
        .iter()
        .position(|todo| todo.id as f64 == id)
        .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "Todo not found".to_string()))
}

fn ensure_title_free(store: &Store, title: &str, ignore_id: u64) -> Result<()> {
    let wanted = title.to_lowercase();
    let taken = store
        .todos
        .iter()
        .any(|todo| todo.id != ignore_id && todo.title.to_lowercase() == wanted);
    if taken {
        let message = "A todo with this title already exists".to_string();
        return Err(ApiError(StatusCode::CONFLICT, message));
    }
    Ok(())
}

async fn health() -> Response {
    reply(StatusCode::OK, &json!({ "status": "ok" }))
}

async fn list_todos(
    State(store): State<Shared>,
    Query(pairs): Query<Vec<(String, String)>>,
) -> Result<Response> {
    let done: Vec<&str> = pairs
        .iter()
        .filter(|(name, _)| name == "done")
        .map(|(_, value)| value.as_str())
        .collect();
    let wanted = match done[..] {
        [] => None,
        ["true"] => Some(true),
        ["false"] => Some(false),
        _ => return Err(bad_request("done must be true or false")),
    };
    let store = lock(&store)?;
    let matching: Vec<&Todo> = store
        .todos
        .iter()
        .filter(|todo| wanted.is_none_or(|done| todo.done == done))
        .collect();
    Ok(reply(StatusCode::OK, &matching))
}

async fn read_todo(State(store): State<Shared>, Path(id): Path<String>) -> Result<Response> {
    let id = parse_id(&id)?;
    let store = lock(&store)?;
    let i = find_todo(&store, id)?;
    Ok(reply(StatusCode::OK, &store.todos[i]))
}

async fn create_todo(
    State(store): State<Shared>,
    Extension(body): Extension<JsonBody>,
) -> Result<Response> {
    let title = trimmed(object(&body)?, "title", 200)?;
    let mut store = lock(&store)?;
    ensure_title_free(&store, &title, 0)?;
    store.last_id += 1;
    let todo = Todo {
        id: store.last_id,
        title,
        done: false,
    };
    let response = reply(StatusCode::CREATED, &todo);
    store.todos.push(todo);
    Ok(response)
}

async fn update_todo(
    State(store): State<Shared>,
    Path(id): Path<String>,
    Extension(body): Extension<JsonBody>,
) -> Result<Response> {
    let id = parse_id(&id)?;
    let fields = object(&body)?;
    // Both fields are optional: each stays None when it was not sent.
    let title = match fields.get("title") {
        Some(_) => Some(trimmed(fields, "title", 200)?),
        None => None,
    };
    let done = match fields.get("done") {
        Some(value) => Some(value.as_bool().ok_or_else(|| {
            let kind = kind_of(Some(value));
            bad_request(format!(
                "done: Invalid input: expected boolean, received {kind}"
            ))
        })?),
        None => None,
    };
    let mut store = lock(&store)?;
    let i = find_todo(&store, id)?;
    if let Some(title) = title {
        ensure_title_free(&store, &title, store.todos[i].id)?;
        store.todos[i].title = title;
    }
    if let Some(done) = done {
        store.todos[i].done = done;
    }
    Ok(reply(StatusCode::OK, &store.todos[i]))
}

async fn delete_todo(State(store): State<Shared>, Path(id): Path<String>) -> Result<StatusCode> {
    let id = parse_id(&id)?;
    let mut store = lock(&store)?;
    let i = find_todo(&store, id)?;
    store.todos.remove(i);
    Ok(StatusCode::NO_CONTENT)
}

async fn not_found() -> ApiError {
    ApiError(StatusCode::NOT_FOUND, "Not Found".to_string())
}

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/health", get(health))
        .route("/todos", get(list_todos).post(create_todo))
        .route(
            "/todos/{id}",
            get(read_todo).patch(update_todo).delete(delete_todo),
        )
        .fallback(not_found)
        .method_not_allowed_fallback(not_found)
        .layer(middleware::from_fn(json_body))
        .with_state(Shared::default());

    let port = std::env::var("PORT")
        .ok()
        .filter(|port| !port.is_empty())
        .unwrap_or_else(|| "3000".to_string());
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}"))
        .await
        .expect("could not use the port");
    println!("Server listening on port {port}");
    axum::serve(listener, app).await.expect("the server failed");
}
