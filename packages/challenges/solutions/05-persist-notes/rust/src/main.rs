use axum::{
    Extension, Router,
    body::{Body, to_bytes},
    extract::{Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
};
use serde::Serialize;
use serde_json::{Map, Value, json};
use sqlx::PgPool;

#[derive(Serialize)]
struct Note {
    id: i32,
    text: String,
}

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

impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> Self {
        internal(error)
    }
}

async fn health() -> Response {
    reply(StatusCode::OK, &json!({ "status": "ok" }))
}

async fn list_notes(State(pool): State<PgPool>) -> Result<Response> {
    let notes: Vec<Note> =
        sqlx::query_as::<_, (i32, String)>("select id, text from notes order by id")
            .fetch_all(&pool)
            .await?
            .into_iter()
            .map(|(id, text)| Note { id, text })
            .collect();
    Ok(reply(StatusCode::OK, &notes))
}

async fn create_note(
    State(pool): State<PgPool>,
    Extension(body): Extension<JsonBody>,
) -> Result<Response> {
    let value = trimmed(object(&body)?, "text", 500)?;
    let (id, text): (i32, String) =
        sqlx::query_as("insert into notes (text) values ($1) returning id, text")
            .bind(value)
            .fetch_one(&pool)
            .await?;
    Ok(reply(StatusCode::CREATED, &Note { id, text }))
}

async fn not_found() -> ApiError {
    ApiError(StatusCode::NOT_FOUND, "Not Found".to_string())
}

#[tokio::main]
async fn main() {
    let url = std::env::var("DATABASE_URL").unwrap_or_default();
    if url.is_empty() {
        eprintln!("DATABASE_URL is not set. Put it in your .env file.");
        std::process::exit(1);
    }
    let pool = PgPool::connect_lazy(&url).expect("DATABASE_URL is not a Postgres address");

    let app = Router::new()
        .route("/health", get(health))
        .route("/notes", get(list_notes).post(create_note))
        .fallback(not_found)
        .method_not_allowed_fallback(not_found)
        .layer(middleware::from_fn(json_body))
        .with_state(pool);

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
