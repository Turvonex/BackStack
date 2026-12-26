use axum::{
    Router,
    http::{StatusCode, header},
    response::IntoResponse,
    routing::get,
};

async fn health() -> impl IntoResponse {
    (
        [(header::CONTENT_TYPE, "application/json; charset=utf-8")],
        r#"{"status":"ok"}"#,
    )
}

async fn not_found() -> StatusCode {
    StatusCode::NOT_FOUND
}

#[tokio::main]
async fn main() {
    // Anything else, including another method on /health, answers 404.
    let app = Router::new()
        .route("/health", get(health))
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
