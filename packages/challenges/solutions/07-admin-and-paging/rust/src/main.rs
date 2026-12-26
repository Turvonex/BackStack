use argon2::{
    Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::Error as PasswordError,
};
use axum::{
    Extension, Router,
    body::{Body, to_bytes},
    extract::{Path, Query, Request, State},
    http::{HeaderMap, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use sqlx::{AssertSqlSafe, PgPool};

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

#[derive(Serialize)]
struct User {
    id: i32,
    email: String,
    name: String,
}

#[derive(Serialize)]
struct Note {
    id: i32,
    text: String,
}

/// The signed-in user, put on the request by protect_notes.
#[derive(Clone, Copy)]
struct UserId(i32);

fn email(fields: &Map<String, Value>) -> Result<String> {
    let value = text(fields, "email")?.trim().to_lowercase();
    check_length("email", &value, 0, 254)?;
    // One "@", no spaces, and a dot inside the part after the "@".
    let shaped = value.split_once('@').is_some_and(|(local, domain)| {
        let dot = |i: usize| domain.as_bytes()[i] == b'.';
        !local.is_empty()
            && !domain.contains('@')
            && (1..domain.len().saturating_sub(1)).any(dot)
            && !value.contains(|c: char| c.is_ascii_whitespace())
    });
    if !shaped {
        return Err(bad_request("email: must be an email address"));
    }
    Ok(value)
}

/// The password field as sent: spaces count.
fn password(fields: &Map<String, Value>, min: usize) -> Result<String> {
    let value = text(fields, "password")?;
    check_length("password", value, min, 200)?;
    Ok(value.to_string())
}

fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token))
}

async fn require_login(pool: &PgPool, headers: &HeaderMap) -> Result<i32> {
    let missing = || {
        let message = "Missing or invalid token".to_string();
        ApiError(StatusCode::UNAUTHORIZED, message)
    };
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .ok_or_else(missing)?;
    sqlx::query_scalar("select user_id from sessions where token_hash = $1 and expires_at > now()")
        .bind(hash_token(token))
        .fetch_optional(pool)
        .await?
        .ok_or_else(missing)
}

/// Asks for a token on /notes and everything under it, known route or not.
async fn protect_notes(
    State(pool): State<PgPool>,
    mut request: Request,
    next: Next,
) -> Result<Response> {
    let path = request.uri().path();
    if path == "/notes" || path.starts_with("/notes/") {
        let id = require_login(&pool, request.headers()).await?;
        request.extensions_mut().insert(UserId(id));
    }
    Ok(next.run(request).await)
}

async fn signup(
    State(pool): State<PgPool>,
    Extension(body): Extension<JsonBody>,
) -> Result<Response> {
    let fields = object(&body)?;
    let address = email(fields)?;
    let secret = password(fields, 8)?;
    let name = trimmed(fields, "name", 100)?;
    // Hashing is slow on purpose, so it runs away from the threads that serve requests.
    let hash = tokio::task::spawn_blocking(move || {
        Argon2::default()
            .hash_password(secret.as_bytes())
            .map(|hash| hash.to_string())
    })
    .await
    .map_err(internal)?
    .map_err(internal)?;
    let inserted: std::result::Result<(i32, String, String), sqlx::Error> = sqlx::query_as(
        "insert into users (email, password_hash, name) values ($1, $2, $3) returning id, email, name",
    )
    .bind(address)
    .bind(hash)
    .bind(name)
    .fetch_one(&pool)
    .await;
    match inserted {
        Ok((id, email, name)) => Ok(reply(StatusCode::CREATED, &User { id, email, name })),
        Err(sqlx::Error::Database(error)) if error.is_unique_violation() => {
            let message = "An account with this email already exists".to_string();
            Err(ApiError(StatusCode::CONFLICT, message))
        }
        Err(error) => Err(error.into()),
    }
}

async fn login(
    State(pool): State<PgPool>,
    Extension(body): Extension<JsonBody>,
) -> Result<Response> {
    let fields = object(&body)?;
    let address = email(fields)?;
    let secret = password(fields, 1)?;
    let wrong = || {
        let message = "Wrong email or password".to_string();
        ApiError(StatusCode::UNAUTHORIZED, message)
    };
    let (id, hash): (i32, String) =
        sqlx::query_as("select id, password_hash from users where email = $1")
            .bind(address)
            .fetch_optional(&pool)
            .await?
            .ok_or_else(wrong)?;
    let checked = tokio::task::spawn_blocking(move || {
        Argon2::default().verify_password(secret.as_bytes(), &PasswordHash::new(&hash)?)
    })
    .await
    .map_err(internal)?;
    match checked {
        Ok(()) => {}
        Err(PasswordError::PasswordInvalid) => return Err(wrong()),
        Err(error) => return Err(internal(error)),
    }
    let mut random = [0u8; 32];
    getrandom::fill(&mut random).map_err(internal)?;
    let token = hex::encode(random);
    sqlx::query("insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '30 days')")
        .bind(hash_token(&token))
        .bind(id)
        .execute(&pool)
        .await?;
    Ok(reply(StatusCode::OK, &json!({ "token": token })))
}

async fn create_note(
    State(pool): State<PgPool>,
    Extension(UserId(user)): Extension<UserId>,
    Extension(body): Extension<JsonBody>,
) -> Result<Response> {
    let value = trimmed(object(&body)?, "text", 500)?;
    let (id, text): (i32, String) =
        sqlx::query_as("insert into notes (user_id, text) values ($1, $2) returning id, text")
            .bind(user)
            .bind(value)
            .fetch_one(&pool)
            .await?;
    Ok(reply(StatusCode::CREATED, &Note { id, text }))
}

async fn read_note(
    State(pool): State<PgPool>,
    Extension(UserId(user)): Extension<UserId>,
    Path(id): Path<String>,
) -> Result<Response> {
    let id = id
        .parse::<f64>()
        .ok()
        .filter(|id| id.fract() == 0.0 && *id >= 1.0 && *id <= f64::from(i32::MAX))
        .ok_or_else(|| bad_request("id must be a whole number from 1 to 2147483647"))?;
    let (id, text): (i32, String) =
        sqlx::query_as("select id, text from notes where id = $1 and user_id = $2")
            .bind(id as i32)
            .bind(user)
            .fetch_optional(&pool)
            .await?
            .ok_or_else(|| ApiError(StatusCode::NOT_FOUND, "Note not found".to_string()))?;
    Ok(reply(StatusCode::OK, &Note { id, text }))
}

async fn health() -> Response {
    reply(StatusCode::OK, &json!({ "status": "ok" }))
}

async fn not_found() -> ApiError {
    ApiError(StatusCode::NOT_FOUND, "Not Found".to_string())
}

const MAX_CURSOR_TIME: i64 = 4_102_444_800_000_000; // the year 2100, in microseconds

/// The place a page ended: when the note was created, and its id.
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Cursor {
    t: i64,
    i: i64,
}

fn encode_cursor(cursor: &Cursor) -> Result<String> {
    Ok(URL_SAFE_NO_PAD.encode(serde_json::to_vec(cursor).map_err(internal)?))
}

fn decode_cursor(value: &str) -> Result<Cursor> {
    URL_SAFE_NO_PAD
        .decode(value)
        .ok()
        // Serde would also read a struct from a list, so ask for an object first.
        .filter(|data| data.trim_ascii_start().starts_with(b"{"))
        .and_then(|data| serde_json::from_slice::<Cursor>(&data).ok())
        .filter(|c| {
            (0..=MAX_CURSOR_TIME).contains(&c.t) && (1..=i64::from(i32::MAX)).contains(&c.i)
        })
        .ok_or_else(|| bad_request("cursor is not valid"))
}

struct ListQuery {
    limit: usize,
    cursor: Option<Cursor>,
    q: Option<String>,
    descending: bool,
}

/// Checks limit, cursor, q and sort, in that order.
fn parse_query(pairs: &[(String, String)]) -> Result<ListQuery> {
    // The first value counts when a name is sent twice.
    let get = |name: &str| pairs.iter().find(|p| p.0 == name).map(|p| p.1.as_str());

    let mut limit = 20;
    if let Some(sent) = get("limit") {
        let sent = match sent.trim() {
            "" => "0",
            other => other,
        };
        let number = sent
            .parse::<f64>()
            .ok()
            .filter(|n| n.is_finite())
            .ok_or_else(|| bad_request("limit: Invalid input: expected number, received NaN"))?;
        if number.fract() != 0.0 {
            return Err(bad_request(
                "limit: Invalid input: expected int, received number",
            ));
        }
        if number < 1.0 {
            return Err(bad_request("limit: Too small: expected number to be >=1"));
        }
        if number > 50.0 {
            return Err(bad_request("limit: Too big: expected number to be <=50"));
        }
        limit = number as usize;
    }
    let encoded = get("cursor");
    if let Some(value) = encoded {
        check_length("cursor", value, 0, 300)?;
    }
    let q = get("q");
    if let Some(value) = q {
        check_length("q", value, 1, 100)?;
    }
    let descending = match get("sort") {
        None | Some("created_at") => false,
        Some("-created_at") => true,
        Some(_) => {
            return Err(bad_request(
                r#"sort: Invalid option: expected one of "created_at"|"-created_at""#,
            ));
        }
    };
    // Read the cursor only after every parameter has passed.
    let cursor = encoded.map(decode_cursor).transpose()?;
    Ok(ListQuery {
        limit,
        cursor,
        q: q.map(str::to_string),
        descending,
    })
}

/// One page of notes. next is null on the last page.
#[derive(Serialize)]
struct Page {
    items: Vec<Note>,
    next: Option<String>,
}

async fn list_notes(
    State(pool): State<PgPool>,
    Extension(UserId(user)): Extension<UserId>,
    Query(pairs): Query<Vec<(String, String)>>,
) -> Result<Response> {
    let query = parse_query(&pairs)?;
    // Only fixed text and placeholder numbers go into the SQL; every value is a parameter.
    let (order, compare) = if query.descending {
        ("created_at desc, id desc", "<")
    } else {
        ("created_at, id", ">")
    };
    let mut filter = "user_id = $1".to_string();
    let mut used = 1;
    if query.q.is_some() {
        used += 1;
        filter += &format!(" and text ilike '%' || ${used} || '%'");
    }
    if query.cursor.is_some() {
        filter += &format!(
            " and (created_at, id) {compare} (timestamptz 'epoch' + ${}::bigint * interval '1 microsecond', ${})",
            used + 1,
            used + 2
        );
        used += 2;
    }
    let sql = format!(
        "select id, text, (extract(epoch from created_at) * 1000000)::bigint as created_us
         from notes where {filter} order by {order} limit ${}",
        used + 1
    );

    let mut statement = sqlx::query_as::<_, (i32, String, i64)>(AssertSqlSafe(sql)).bind(user);
    if let Some(q) = &query.q {
        let escaped = q
            .replace('\\', r"\\")
            .replace('%', r"\%")
            .replace('_', r"\_");
        statement = statement.bind(escaped);
    }
    if let Some(cursor) = &query.cursor {
        statement = statement.bind(cursor.t).bind(cursor.i);
    }
    let mut rows = statement
        .bind(query.limit as i64 + 1)
        .fetch_all(&pool)
        .await?;

    // The one extra row only says that there is another page.
    let more = rows.len() > query.limit;
    rows.truncate(query.limit);
    let next = match rows.last() {
        Some(&(id, _, created)) if more => Some(encode_cursor(&Cursor {
            t: created,
            i: i64::from(id),
        })?),
        _ => None,
    };
    let items = rows
        .into_iter()
        .map(|(id, text, _)| Note { id, text })
        .collect();
    Ok(reply(StatusCode::OK, &Page { items, next }))
}

#[derive(Serialize)]
struct AdminUser {
    id: i32,
    email: String,
    name: String,
    role: String,
}

async fn require_role(pool: &PgPool, user: i32, role: &str) -> Result<()> {
    let actual: Option<String> = sqlx::query_scalar("select role from users where id = $1")
        .bind(user)
        .fetch_optional(pool)
        .await?;
    if actual.as_deref() != Some(role) {
        let message = "You are not allowed to do this".to_string();
        return Err(ApiError(StatusCode::FORBIDDEN, message));
    }
    Ok(())
}

async fn list_users(State(pool): State<PgPool>, headers: HeaderMap) -> Result<Response> {
    let user = require_login(&pool, &headers).await?;
    require_role(&pool, user, "admin").await?;
    let users: Vec<AdminUser> = sqlx::query_as::<_, (i32, String, String, String)>(
        "select id, email, name, role from users order by id",
    )
    .fetch_all(&pool)
    .await?
    .into_iter()
    .map(|(id, email, name, role)| AdminUser {
        id,
        email,
        name,
        role,
    })
    .collect();
    Ok(reply(StatusCode::OK, &users))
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
        .route("/signup", post(signup))
        .route("/login", post(login))
        .route("/notes", get(list_notes).post(create_note))
        .route("/notes/{id}", get(read_note))
        .route("/admin/users", get(list_users))
        .fallback(not_found)
        .method_not_allowed_fallback(not_found)
        // The layer added last runs first: the body is read before the token is checked.
        .layer(middleware::from_fn_with_state(pool.clone(), protect_notes))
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
