// timeutil.rs — 不引入 chrono 的時間工具。
// 只用到 UTC 的 ISO 字串與「檔名用」時間戳，足以應付備份檔命名與紀錄時間。

use std::time::{SystemTime, UNIX_EPOCH};

/// 目前 Unix 秒數。
pub fn unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

/// ISO 8601（UTC）簡易版，例：`2026-11-25T04:05:06Z`。
pub fn iso_now() -> String {
    iso_from_secs(unix_secs())
}

pub fn iso_from_secs(secs: u64) -> String {
    let days = secs / 86400;
    let rem = secs % 86400;
    let (y, mo, d) = days_to_ymd(days);
    format!(
        "{y:04}-{mo:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

/// 檔名用時間戳，例：`20261125-040506`（可直接字串排序）。
pub fn stamp_now() -> String {
    stamp_from_secs(unix_secs())
}

pub fn stamp_from_secs(secs: u64) -> String {
    let days = secs / 86400;
    let rem = secs % 86400;
    let (y, mo, d) = days_to_ymd(days);
    format!(
        "{y:04}{mo:02}{d:02}-{:02}{:02}{:02}",
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

/// Howard Hinnant 的 civil_from_days 演算法：1970-01-01 起的天數 → (年, 月, 日)。
pub fn days_to_ymd(days: u64) -> (u64, u64, u64) {
    let z = days as i64 + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe as u64 + era as u64 * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    (y, m, d)
}

#[cfg(test)]
mod tests {
    use super::{days_to_ymd, iso_from_secs, stamp_from_secs};

    #[test]
    fn epoch_is_1970_01_01() {
        assert_eq!(days_to_ymd(0), (1970, 1, 1));
    }

    #[test]
    fn known_date_2024_01_01() {
        assert_eq!(days_to_ymd(19723), (2024, 1, 1));
    }

    #[test]
    fn iso_format_is_sortable_and_utc() {
        // 2026-11-25T04:05:06Z
        assert_eq!(iso_from_secs(1795579506), "2026-11-25T04:05:06Z");
        assert_eq!(stamp_from_secs(1795579506), "20261125-040506");
    }
}
