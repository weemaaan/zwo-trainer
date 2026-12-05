//! Live ride data for a Home Assistant webhook: one small JSON POST to the address the rider entered.
//! The UI decides what and when (ui/js/hass.js); this only checks the address and sends.

use serde_json::Value;
use std::time::Duration;

/// Only `http(s)://host/…/api/webhook/<id>`: the command can't be used to post anywhere else on a server.
pub fn webhook_url(raw: &str) -> Result<reqwest::Url, String> {
    let bad = || "Enter the full webhook address: http://…/api/webhook/<id>".to_string();
    let url = reqwest::Url::parse(raw.trim()).map_err(|_| bad())?;
    let id = url.path().split_once("/api/webhook/").map(|(_, id)| id).unwrap_or("");
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() || id.is_empty() || id.contains('/') {
        return Err(bad());
    }
    Ok(url)
}

/// POST `payload` as JSON. No proxy (Home Assistant is on the home network), no redirects, and a short
/// time limit: a late reading is worthless.
pub async fn post(url: &str, payload: &Value) -> Result<(), String> {
    let url = webhook_url(url)?;
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(3))
        .build()
        .map_err(|e| e.to_string())?;
    // the address holds the webhook's secret id: keep it out of error texts
    let status = client.post(url).json(payload).send().await.map_err(|e| e.without_url().to_string())?.status();
    if status.is_success() { Ok(()) } else { Err(format!("HTTP {}", status.as_u16())) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};

    #[test]
    fn only_webhook_addresses() {
        assert!(webhook_url(" http://homeassistant.local:8123/api/webhook/abc ").is_ok());
        assert!(webhook_url("https://x.example/ha/api/webhook/abc").is_ok());
        for bad in ["", "homeassistant.local:8123/api/webhook/abc", "file:///api/webhook/abc", "http://h/api/webhook/", "http://h/api/states", "http://h/api/webhook/a/b"] {
            assert!(webhook_url(bad).is_err(), "{bad}");
        }
    }

    /// A one-request server answering `status`; returns its webhook address and what it received.
    fn serve(status: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/api/webhook/secret123", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let (mut got, mut buf) = (Vec::new(), [0u8; 1024]);
            while !got.ends_with(b"}") {
                let n = s.read(&mut buf).unwrap();
                if n == 0 { break; }
                got.extend_from_slice(&buf[..n]);
            }
            write!(s, "HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
            String::from_utf8_lossy(&got).into_owned()
        });
        (url, handle)
    }

    #[tokio::test]
    async fn posts_json_and_reports_errors() {
        let (url, server) = serve("200 OK");
        post(&url, &json!({ "state": "riding", "power": 200 })).await.unwrap();
        let req = server.join().unwrap();
        assert!(req.starts_with("POST /api/webhook/secret123 "), "{req}");
        assert!(req.to_lowercase().contains("content-type: application/json"));
        assert!(req.ends_with(r#"{"power":200,"state":"riding"}"#), "{req}");

        let (url, server) = serve("405 Method Not Allowed");
        assert_eq!(post(&url, &json!({})).await.unwrap_err(), "HTTP 405");
        server.join().unwrap();

        let err = post("http://127.0.0.1:1/api/webhook/secret123", &json!({})).await.unwrap_err();
        assert!(!err.contains("secret123"), "{err}");
    }
}
