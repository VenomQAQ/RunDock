use regex::Regex;
use std::collections::HashMap;
use std::net::{SocketAddr, TcpStream};
use std::sync::OnceLock;
use std::time::Duration;

fn ansi_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\x1b\[[0-9;?]*[ -/]*[@-~]").unwrap())
}

fn port_regexes() -> &'static [Regex] {
    static RES: OnceLock<Vec<Regex>> = OnceLock::new();
    RES.get_or_init(|| {
        vec![
            Regex::new(r"(?i)https?://(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})").unwrap(),
            Regex::new(r"(?i)(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{2,5})").unwrap(),
            Regex::new(r"(?i)(?:listening\s+on|running\s+at|started\s+on|serving\s+on|port)\s*(?:http://[^\s:]+)?:?\s*(\d{2,5})").unwrap(),
        ]
    })
}

/// Strip ANSI escape codes and extract likely listening ports from a log line.
pub fn extract_ports_from_line(line: &str) -> Vec<u16> {
    let clean = ansi_regex().replace_all(line, "");
    let mut found = Vec::new();
    for re in port_regexes() {
        for cap in re.captures_iter(&clean) {
            if let Some(m) = cap.get(1) {
                if let Ok(port) = m.as_str().parse::<u16>() {
                    if (80..=65535).contains(&port) && !found.contains(&port) {
                        found.push(port);
                    }
                }
            }
        }
    }
    found
}

/// Fast local TCP probe to check if each port is currently accepting connections.
pub fn check_ports_listening(ports: &[u16]) -> HashMap<u16, bool> {
    let mut result = HashMap::with_capacity(ports.len());
    let timeout = Duration::from_millis(80);
    for &port in ports {
        let v4: SocketAddr = ([127, 0, 0, 1], port).into();
        let v6: SocketAddr = ([0, 0, 0, 0, 0, 0, 0, 1], port).into();
        let active = TcpStream::connect_timeout(&v4, timeout).is_ok()
            || TcpStream::connect_timeout(&v6, timeout).is_ok();
        result.insert(port, active);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_ports_from_various_logs() {
        assert_eq!(
            extract_ports_from_line("  \x1b[32m➜\x1b[39m  \x1b[1mLocal\x1b[22m:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m"),
            vec![5173]
        );
        assert_eq!(
            extract_ports_from_line("Server listening on http://127.0.0.1:8080"),
            vec![8080]
        );
        assert_eq!(
            extract_ports_from_line("App started on port 3001"),
            vec![3001]
        );
    }
}
