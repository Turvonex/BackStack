use axum::{
    Router,
    body::{Body, to_bytes},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde_json::from_slice;

fn json(status: StatusCode, body: impl IntoResponse) -> Response {
    let content_type = [(header::CONTENT_TYPE, "application/json; charset=utf-8")];
    (status, content_type, body).into_response()
}

fn is_json(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|kind| kind.trim().eq_ignore_ascii_case("application/json"))
}

/// Drops the spaces between JSON tokens, so keys keep their order and numbers stay as written.
fn compact(body: &[u8]) -> Vec<u8> {
    let (mut in_string, mut escaped) = (false, false);
    let mut out = Vec::with_capacity(body.len());
    for &byte in body {
        if in_string {
            in_string = escaped || byte != b'"';
            escaped = !escaped && byte == b'\\';
        } else if matches!(byte, b' ' | b'\t' | b'\r' | b'\n') {
            continue;
        } else {
            in_string = byte == b'"';
        }
        out.push(byte);
    }
    out
}

async fn echo(headers: HeaderMap, body: Body) -> Response {
    // A body that is not sent as JSON is not read, so nothing comes back.
    if !is_json(&headers) {
        return StatusCode::OK.into_response();
    }
    let Ok(body) = to_bytes(body, 100 * 1024).await else {
        let too_large = r#"{"error":"Request body is too large"}"#;
        return json(StatusCode::PAYLOAD_TOO_LARGE, too_large);
    };
    if body.is_empty() {
        return json(StatusCode::OK, "{}");
    }
    let valid = from_slice::<serde::de::IgnoredAny>(&body).is_ok();
    let compacted = compact(&body);
    if !valid || !matches!(compacted.first(), Some(b'{' | b'[')) {
        let invalid = r#"{"error":"Request body is not valid JSON"}"#;
        return json(StatusCode::BAD_REQUEST, invalid);
    }
    json(StatusCode::OK, compacted)
}

async fn health() -> Response {
    json(StatusCode::OK, r#"{"status":"ok"}"#)
}

async fn not_found() -> StatusCode {
    StatusCode::NOT_FOUND
}

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/health", get(health))
        .route("/echo", post(echo))
        .method_not_allowed_fallback(not_found);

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
