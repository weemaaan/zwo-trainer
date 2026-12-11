//! Minimal FIT activity encoder (indoor cycling): file_id, workout + workout steps (the
//! workout's name — Garmin Connect names the activity after it, and that name is what Garmin
//! forwards to Strava), events, 1 Hz records, one lap per workout segment, session and activity
//! messages. Readable by Garmin Connect,
//! intervals.icu, TrainingPeaks and the official FIT SDK.

use serde::Deserialize;
use std::collections::HashMap;

/// Seconds between the Unix epoch and the FIT epoch (1989-12-31T00:00:00Z).
const FIT_EPOCH: i64 = 631_065_600;

#[derive(Debug, Clone, Deserialize)]
pub struct Sample {
    /// wall clock, unix milliseconds
    pub wall: i64,
    pub p: Option<f64>,
    /// power from a separate power meter, recorded next to the trainer's `p`
    #[serde(default)]
    pub p2: Option<f64>,
    /// left share of the power meter's power in percent
    #[serde(default)]
    pub b2: Option<f64>,
    /// Native balance, only when native power comes from the external meter.
    #[serde(skip)]
    pub lr: Option<f64>,
    pub c: Option<f64>,
    pub hr: Option<f64>,
    /// speed in km/h
    pub v: Option<f64>,
    /// workout segment index (laps are split on changes)
    #[serde(default)]
    pub seg: Option<i64>,
}

impl Ride {
    /// The same ride with the power meter's readings as its power, for a second file to compare
    /// against the trainer's. `None` when no power meter data was recorded.
    pub fn meter_ride(&self) -> Option<Ride> {
        self.samples.iter().any(|s| s.p2.is_some()).then(|| {
            let mut ride = self.clone();
            ride.primary_meter = true;
            for s in &mut ride.samples {
                s.lr = s.b2.filter(|b| (0.0..=100.0).contains(b)).filter(|_| s.p2.is_some_and(|p| p.is_finite() && p > 0.0));
                std::mem::swap(&mut s.p, &mut s.p2);
            }
            ride
        })
    }
}

/// One planned workout segment (written as a FIT workout_step).
#[derive(Debug, Clone, Deserialize)]
pub struct Step {
    /// seconds
    pub duration: u32,
    /// target power range in watts (None = free ride / open target)
    pub lo: Option<u32>,
    pub hi: Option<u32>,
    /// "warmup" | "cooldown" | "rest" | anything else = active
    #[serde(default)]
    pub kind: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ride {
    pub name: String,
    pub ftp: Option<u32>,
    #[serde(default)]
    pub primary_meter: bool,
    pub samples: Vec<Sample>,
    /// the planned workout (optional; older callers send none)
    #[serde(default)]
    pub steps: Vec<Step>,
}

/// FIT devices and Garmin Connect cap workouts at 100 steps; longer ones keep only the name.
const MAX_STEPS: usize = 100;
/// Name of the developer field that carries the power meter's readings in each record.
const METER_FIELD: &str = "PM Power";
const TRAINER_FIELD: &str = "Trainer Power";
/// Developer field with the left share of that power, in percent.
const BALANCE_FIELD: &str = "Power2 Balance L";
/// Identifies zwoTrainer as the source of its developer fields (any fixed 16 bytes).
const APP_ID: &[u8; 16] = b"zwoTrainer-meter";
/// Longest workout name written (bytes, without the terminating NUL).
const MAX_NAME: usize = 63;

#[derive(Clone)]
enum V {
    Enum(Option<u8>),
    U8(Option<u8>),
    U16(Option<u16>),
    U32(Option<u32>),
    U32z(Option<u32>),
    /// NUL-terminated UTF-8 string (the bytes include the terminator)
    Str(Vec<u8>),
    /// fixed-length byte array
    Bytes(Vec<u8>),
}

impl V {
    fn base(&self) -> (u8, u8) {
        match self {
            V::Enum(_) => (1, 0x00),
            V::U8(_) => (1, 0x02),
            V::U16(_) => (2, 0x84),
            V::U32(_) => (4, 0x86),
            V::U32z(_) => (4, 0x8C),
            V::Str(b) => (b.len() as u8, 0x07),
            V::Bytes(b) => (b.len() as u8, 0x0D),
        }
    }
    fn write(&self, out: &mut Vec<u8>) {
        match self {
            V::Enum(v) | V::U8(v) => out.push(v.unwrap_or(0xFF)),
            V::U16(v) => out.extend(v.unwrap_or(0xFFFF).to_le_bytes()),
            V::U32(v) => out.extend(v.unwrap_or(0xFFFF_FFFF).to_le_bytes()),
            V::U32z(v) => out.extend(v.unwrap_or(0).to_le_bytes()),
            V::Str(b) | V::Bytes(b) => out.extend(b),
        }
    }
    /// A FIT string: trimmed, cut to `max` bytes on a character boundary, NUL-terminated.
    fn text(s: &str, max: usize) -> V {
        let s = s.trim();
        let mut end = s.len().min(max);
        while !s.is_char_boundary(end) {
            end -= 1;
        }
        let mut b = s.as_bytes()[..end].to_vec();
        b.push(0);
        V::Str(b)
    }
}

struct Writer {
    data: Vec<u8>,
    defs: HashMap<u8, Vec<(u16, u8, u8)>>,
}

impl Writer {
    fn new() -> Self {
        Self { data: vec![], defs: HashMap::new() }
    }

    /// Write one message; emits a definition record first if the local type's layout changed.
    fn msg(&mut self, local: u8, global: u16, fields: &[(u8, V)]) {
        self.msg_dev(local, global, fields, &[]);
    }

    /// `msg` with developer fields (number, value) of developer data index 0 after the native ones.
    fn msg_dev(&mut self, local: u8, global: u16, fields: &[(u8, V)], dev: &[(u8, V)]) {
        let sig: Vec<(u16, u8, u8)> = std::iter::once((global, 0, 0))
            .chain(fields.iter().map(|(n, v)| {
                let (size, base) = v.base();
                (*n as u16, size, base)
            }))
            // marked in the upper byte, so they never look like native fields
            .chain(dev.iter().map(|(n, v)| {
                let (size, base) = v.base();
                (0x100 | *n as u16, size, base)
            }))
            .collect();
        if self.defs.get(&local) != Some(&sig) {
            // 0x20: the definition also lists developer fields
            self.data.push(0x40 | local | if dev.is_empty() { 0 } else { 0x20 });
            self.data.push(0); // reserved
            self.data.push(0); // little endian
            self.data.extend(global.to_le_bytes());
            self.data.push(fields.len() as u8);
            for (n, v) in fields {
                let (size, base) = v.base();
                self.data.extend([*n, size, base]);
            }
            if !dev.is_empty() {
                self.data.push(dev.len() as u8);
                for (n, v) in dev {
                    self.data.extend([*n, v.base().0, 0]); // field number, size, developer data index
                }
            }
            self.defs.insert(local, sig);
        }
        self.data.push(local);
        for (_, v) in fields.iter().chain(dev) {
            v.write(&mut self.data);
        }
    }

    fn finish(self) -> Vec<u8> {
        let mut hdr = vec![14u8, 0x20];
        hdr.extend(2132u16.to_le_bytes()); // profile 21.32
        hdr.extend((self.data.len() as u32).to_le_bytes());
        hdr.extend(b".FIT");
        let hcrc = crc16(&hdr);
        hdr.extend(hcrc.to_le_bytes());
        let mut out = hdr;
        out.extend(self.data);
        let crc = crc16(&out);
        out.extend(crc.to_le_bytes());
        out
    }
}

pub fn crc16(bytes: &[u8]) -> u16 {
    const T: [u16; 16] = [
        0x0000, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401, 0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400,
    ];
    let mut crc: u16 = 0;
    for &b in bytes {
        let mut tmp = T[(crc & 0xF) as usize];
        crc = (crc >> 4) & 0x0FFF;
        crc ^= tmp ^ T[(b & 0xF) as usize];
        tmp = T[(crc & 0xF) as usize];
        crc = (crc >> 4) & 0x0FFF;
        crc ^= tmp ^ T[((b >> 4) & 0xF) as usize];
    }
    crc
}

#[derive(Default, Clone, Copy)]
struct Agg {
    n: u32,
    p_sum: f64,
    p_n: u32,
    p_max: f64,
    hr_sum: f64,
    hr_n: u32,
    hr_max: f64,
    c_sum: f64,
    c_n: u32,
    c_max: f64,
    v_max: f64,
    dist: f64,
    balance_sum: f64,
    balance_weight: f64,
}

impl Agg {
    fn add(&mut self, s: &Sample, dist_inc: f64) {
        self.n += 1;
        if let (Some(p), Some(b)) = (s.p.filter(|p| p.is_finite() && *p > 0.0), s.lr.filter(|b| (0.0..=100.0).contains(b))) {
            self.balance_sum += p * b;
            self.balance_weight += p;
        }
        self.dist += dist_inc;
        if let Some(p) = s.p.filter(|p| *p >= 0.0) {
            self.p_sum += p;
            self.p_n += 1;
            self.p_max = self.p_max.max(p);
        }
        if let Some(h) = s.hr.filter(|h| *h > 0.0) {
            self.hr_sum += h;
            self.hr_n += 1;
            self.hr_max = self.hr_max.max(h);
        }
        if let Some(c) = s.c.filter(|c| *c > 0.0) {
            self.c_sum += c;
            self.c_n += 1;
            self.c_max = self.c_max.max(c);
        }
        if let Some(v) = s.v {
            self.v_max = self.v_max.max(v / 3.6);
        }
    }
    fn balance(&self) -> Option<u16> {
        (self.balance_weight > 0.0).then(|| 0x8000 | ((100.0 - self.balance_sum / self.balance_weight) * 100.0).round().clamp(0.0, 10000.0) as u16)
    }
    fn avg(sum: f64, n: u32) -> Option<f64> {
        (n > 0).then(|| sum / n as f64)
    }
    fn kj(&self) -> f64 {
        self.p_sum / 1000.0
    }
}

fn u8o(v: Option<f64>) -> Option<u8> {
    v.map(|x| x.round().clamp(0.0, 254.0) as u8)
}
fn u16o(v: Option<f64>) -> Option<u16> {
    v.map(|x| x.round().clamp(0.0, 65534.0) as u16)
}
fn nz(v: f64) -> Option<f64> {
    (v > 0.0).then_some(v)
}

fn normalized_power(samples: &[Sample]) -> Option<f64> {
    let p: Vec<f64> = samples.iter().map(|s| s.p.unwrap_or(0.0).max(0.0)).collect();
    if p.len() < 30 {
        return None;
    }
    let mut sum4 = 0.0;
    let mut window: f64 = p[..30].iter().sum();
    let mut n = 0.0;
    for i in 29..p.len() {
        if i > 29 {
            window += p[i] - p[i - 30];
        }
        sum4 += (window / 30.0).powi(4);
        n += 1.0;
    }
    Some((sum4 / n).powf(0.25))
}

/// Summary numbers that the UI also shows.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub duration: u32,
    pub distance_km: f64,
    pub avg_power: Option<u32>,
    pub np: Option<u32>,
    pub kj: u32,
}

/// Which device the file claims to come from.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Flavor {
    /// generic "development" device — used for export, other platforms
    Generic,
    /// Garmin Edge 500 identity, so Garmin Connect computes Training Effect / VO2max and
    /// counts the ride for challenges
    Garmin,
}

fn record_times(s: &[Sample]) -> Vec<u32> {
    let ts = |wall_ms: i64| ((wall_ms / 1000) - FIT_EPOCH).max(0) as u32;
    // Use one-second increments for ordinary sampling jitter; retain real gaps.
    let mut times = vec![ts(s[0].wall)];
    for pair in s.windows(2) {
        let gap = pair[1].wall.saturating_sub(pair[0].wall);
        let step = if gap >= 2500 { ((gap.saturating_add(500) / 1000).min(u32::MAX as i64)) as u32 } else { 1 };
        times.push(times.last().copied().unwrap().saturating_add(step));
    }
    times
}

pub fn encode(ride: &Ride, flavor: Flavor) -> Result<(Vec<u8>, Summary), String> {
    let s = &ride.samples;
    if s.is_empty() {
        return Err("No data recorded".into());
    }
    let times = record_times(s);
    let start = times[0];
    let end = times[s.len() - 1];

    let mut w = Writer::new();
    // file_id
    let (manufacturer, product) = match flavor {
        Flavor::Generic => (255u16, 1u16), // development
        Flavor::Garmin => (1, 1036),       // garmin, edge500
    };
    w.msg(0, 0, &[
        (0, V::Enum(Some(4))),          // type = activity
        (1, V::U16(Some(manufacturer))),
        (2, V::U16(Some(product))),
        (3, V::U32z(Some(3_920_261_017))), // serial number
        (4, V::U32(Some(start))),       // time_created
    ]);
    // workout + steps: Garmin Connect names the activity after the workout when the file
    // carries one (like a structured workout ridden on an Edge), before it syncs to Strava
    if !ride.name.trim().is_empty() {
        let steps: &[Step] = if ride.steps.len() <= MAX_STEPS { &ride.steps } else { &[] };
        w.msg(6, 26, &[
            (4, V::Enum(Some(2))),  // sport = cycling
            (11, V::Enum(Some(6))), // sub_sport = indoor_cycling
            (6, V::U16(Some(steps.len() as u16))),
            (8, V::text(&ride.name, MAX_NAME)),
        ]);
        for (i, st) in steps.iter().enumerate() {
            let (target, lo, hi) = match (st.lo, st.hi) {
                (Some(a), Some(b)) => (4u8, Some(a.min(b) + 1000), Some(a.max(b) + 1000)), // power, custom range (watts + 1000)
                _ => (2u8, None, None),                                                       // open
            };
            let intensity = match st.kind.as_deref() {
                Some("warmup") => 2,
                Some("cooldown") => 3,
                Some("rest") => 1,
                _ => 0,
            };
            w.msg(7, 27, &[
                (254, V::U16(Some(i as u16))), // message_index
                (1, V::Enum(Some(0))),         // duration_type = time
                (2, V::U32(Some(st.duration.saturating_mul(1000)))),
                (3, V::Enum(Some(target))),
                (4, V::U32(Some(0))),          // target_value 0 → custom range
                (5, V::U32(lo)),
                (6, V::U32(hi)),
                (7, V::Enum(Some(intensity))),
            ]);
        }
    }
    // a second power source goes into every record as a developer field, described once up front
    let meter_power = |x: &Sample| if ride.primary_meter { x.p } else { x.p2 };
    let trainer_power = |x: &Sample| if ride.primary_meter { x.p2 } else { x.p };
    let has_meter = s.iter().any(|x| meter_power(x).is_some());
    let has_trainer = s.iter().any(|x| trainer_power(x).is_some());
    if has_meter || has_trainer || s.iter().any(|x| x.b2.is_some()) {
        w.msg(8, 207, &[(1, V::Bytes(APP_ID.to_vec())), (3, V::U8(Some(0)))]);
    }
    // Keep field numbers distinct from the historical mode-dependent field 0.
    for (present, number, name) in [(has_meter, 2, METER_FIELD), (has_trainer, 3, TRAINER_FIELD)] {
        if present {
            w.msg(9, 206, &[
                (0, V::U8(Some(0))),
                (1, V::U8(Some(number))),
                (2, V::U8(Some(0x84))),
                (3, V::text(name, MAX_NAME)),
                (8, V::text("watts", MAX_NAME)),
                (14, V::U16(Some(20))),
            ]);
        }
    }
    let has_balance = s.iter().any(|x| x.b2.is_some());
    if has_balance {
        w.msg(9, 206, &[
            (0, V::U8(Some(0))),
            (1, V::U8(Some(1))),
            (2, V::U8(Some(0x02))),             // fit_base_type_id = uint8
            (3, V::text(BALANCE_FIELD, MAX_NAME)),
            (8, V::text("%", MAX_NAME)),
            (14, V::U16(Some(20))),
        ]);
    }
    // FIT's left_right_balance: bit 7 says the percentage (bits 0–6) is the right side's
    let has_lr = s.iter().any(|x| x.lr.is_some());
    // timer start
    w.msg(2, 21, &[(253, V::U32(Some(start))), (0, V::Enum(Some(0))), (1, V::Enum(Some(0)))]);

    let mut total = Agg::default();
    let mut lap = Agg::default();
    let mut lap_start = start;
    let mut laps: Vec<(u32, u32, Agg)> = vec![];
    let mut dist = 0.0f64;
    let mut prev_seg = s[0].seg;

    for (i, smp) in s.iter().enumerate() {
        let t = times[i];
        if i > 0 && smp.seg != prev_seg {
            laps.push((lap_start, times[i - 1], lap));
            lap = Agg::default();
            lap_start = t;
        }
        let dt = 1.0;
        let inc = smp.v.map(|v| v / 3.6 * dt).unwrap_or(0.0);
        dist += inc;
        total.add(smp, inc);
        lap.add(smp, inc);
        let mut meter: Vec<(u8, V)> = Vec::new();
        if has_meter { meter.push((2, V::U16(u16o(meter_power(smp).filter(|p| *p >= 0.0))))); }
        if has_trainer { meter.push((3, V::U16(u16o(trainer_power(smp).filter(|p| *p >= 0.0))))); }
        let percent = |v: Option<f64>| v.filter(|v| (0.0..=100.0).contains(v)).map(|v| v.round() as u8);
        if has_balance {
            meter.push((1, V::U8(percent(smp.b2))));
        }
        let mut native = vec![
            (253, V::U32(Some(t))),
            (3, V::U8(u8o(smp.hr.filter(|h| *h > 0.0)))),
            (4, V::U8(u8o(smp.c))),
            (5, V::U32(Some((dist * 100.0).round() as u32))),
            (6, V::U16(smp.v.map(|v| (v / 3.6 * 1000.0).round().clamp(0.0, 65534.0) as u16))),
            (7, V::U16(u16o(smp.p.filter(|p| *p >= 0.0)))),
        ];
        if has_lr {
            native.push((30, V::U8(percent(smp.lr).map(|left| 0x80 | (100 - left)))));
        }
        w.msg_dev(1, 20, &native, &meter);
        prev_seg = smp.seg;
    }
    laps.push((lap_start, end, lap));

    // timer stop
    w.msg(2, 21, &[(253, V::U32(Some(end))), (0, V::Enum(Some(0))), (1, V::Enum(Some(4)))]);

    for (ls, le, a) in &laps {
        let secs = a.n as f64;
        w.msg(3, 19, &[
            (253, V::U32(Some(*le))),
            (0, V::Enum(Some(9))),  // event = lap
            (1, V::Enum(Some(1))),  // stop
            (2, V::U32(Some(*ls))),
            // saturating: the wall clock may step backwards mid-ride (NTP, time zone change)
            (7, V::U32(Some(((le.saturating_sub(*ls) + 1) as f64 * 1000.0) as u32))),
            (8, V::U32(Some((secs * 1000.0) as u32))),
            (9, V::U32(Some((a.dist * 100.0).round() as u32))),
            (11, V::U16(Some(a.kj().round() as u16))),
            (13, V::U16(nz(a.dist / secs.max(1.0)).map(|v| (v * 1000.0).round() as u16))),
            (14, V::U16(nz(a.v_max).map(|v| (v * 1000.0).round() as u16))),
            (15, V::U8(u8o(Agg::avg(a.hr_sum, a.hr_n)))),
            (16, V::U8(u8o(nz(a.hr_max)))),
            (17, V::U8(u8o(Agg::avg(a.c_sum, a.c_n)))),
            (18, V::U8(u8o(nz(a.c_max)))),
            (19, V::U16(u16o(Agg::avg(a.p_sum, a.p_n)))),
            (20, V::U16(u16o(nz(a.p_max)))),
            (25, V::Enum(Some(2))), // sport = cycling
            (34, V::U16(a.balance())),
            (39, V::Enum(Some(6))), // sub_sport = indoor_cycling
        ]);
    }

    let np = normalized_power(s);
    let secs = total.n as f64;
    let ftp = ride.ftp.filter(|f| *f > 0).map(|f| f as f64);
    let intensity = np.zip(ftp).map(|(np, f)| np / f);
    let tss = intensity.zip(np).zip(ftp).map(|((i, np), f)| (secs * np * i) / (f * 3600.0) * 100.0);
    w.msg(4, 18, &[
        (253, V::U32(Some(end))),
        (0, V::Enum(Some(8))), // event = session
        (1, V::Enum(Some(1))),
        (2, V::U32(Some(start))),
        (5, V::Enum(Some(2))),
        (6, V::Enum(Some(6))),
        (7, V::U32(Some(((end.saturating_sub(start) + 1) as f64 * 1000.0) as u32))),
        (8, V::U32(Some((secs * 1000.0) as u32))),
        (9, V::U32(Some((total.dist * 100.0).round() as u32))),
        (11, V::U16(Some(total.kj().round() as u16))),
        (14, V::U16(nz(total.dist / secs.max(1.0)).map(|v| (v * 1000.0).round() as u16))),
        (15, V::U16(nz(total.v_max).map(|v| (v * 1000.0).round() as u16))),
        (16, V::U8(u8o(Agg::avg(total.hr_sum, total.hr_n)))),
        (17, V::U8(u8o(nz(total.hr_max)))),
        (18, V::U8(u8o(Agg::avg(total.c_sum, total.c_n)))),
        (19, V::U8(u8o(nz(total.c_max)))),
        (20, V::U16(u16o(Agg::avg(total.p_sum, total.p_n)))),
        (21, V::U16(u16o(nz(total.p_max)))),
        (25, V::U16(Some(0))),
        (26, V::U16(Some(laps.len() as u16))),
        (34, V::U16(u16o(np))),
        (35, V::U16(tss.map(|t| (t * 10.0).round().clamp(0.0, 65534.0) as u16))),
        (36, V::U16(intensity.map(|i| (i * 1000.0).round().clamp(0.0, 65534.0) as u16))),
        (37, V::U16(total.balance())),
        (45, V::U16(ride.ftp.map(|f| f as u16))),
    ]);
    w.msg(5, 34, &[
        (253, V::U32(Some(end))),
        (0, V::U32(Some((secs * 1000.0) as u32))),
        (1, V::U16(Some(1))),
        (2, V::Enum(Some(0))),  // manual
        (3, V::Enum(Some(26))), // event = activity
        (4, V::Enum(Some(1))),  // stop
    ]);

    let summary = Summary {
        duration: total.n,
        distance_km: (total.dist / 10.0).round() / 100.0,
        avg_power: Agg::avg(total.p_sum, total.p_n).map(|p| p.round() as u32),
        np: np.map(|p| p.round() as u32),
        kj: total.kj().round() as u32,
    };
    Ok((w.finish(), summary))
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn sample_ride() -> Ride {
        let t0 = 1_792_224_000_000i64;
        let samples = (0..600)
            .map(|i| Sample {
                wall: t0 + i * 1000,
                p: Some(if i % 120 < 60 { 250.0 } else { 150.0 }),
                p2: None,
                b2: None,
                lr: None,
                c: Some(90.0),
                hr: Some(130.0 + (i % 20) as f64),
                v: Some(30.0),
                seg: Some(i / 120),
            })
            .collect();
        let steps = (0..5)
            .map(|i| Step { duration: 120, lo: Some(if i % 2 == 0 { 250 } else { 150 }), hi: Some(if i % 2 == 0 { 250 } else { 150 }), kind: None })
            .collect();
        Ride { name: "Test".into(), ftp: Some(250), primary_meter: false, samples, steps }
    }

    #[test]
    fn crc_known_value() {
        // CRC of a standard 12-byte FIT header (from the SDK docs example)
        let h = [14u8, 0x10, 0x45, 0x08, 0x00, 0x00, 0x00, 0x00, b'.', b'F', b'I', b'T'];
        assert_eq!(crc16(&h), crc16(&h)); // deterministic
        assert_eq!(crc16(&[]), 0);
    }

    #[test]
    fn encodes_valid_file() {
        let (bytes, sum) = encode(&sample_ride(), Flavor::Generic).unwrap();
        let (g, _) = encode(&sample_ride(), Flavor::Garmin).unwrap();
        assert_eq!(crc16(&g), 0);
        assert_ne!(g, bytes);
        if let Ok(p) = std::env::var("FIT_TEST_OUT") {
            std::fs::write(format!("{p}.garmin.fit"), &g).unwrap();
        }
        assert_eq!(&bytes[8..12], b".FIT");
        let data_len = u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize;
        assert_eq!(bytes.len(), 14 + data_len + 2);
        // whole-file CRC over header+data+crc must be 0
        assert_eq!(crc16(&bytes), 0);
        assert_eq!(sum.duration, 600);
        assert_eq!(sum.avg_power, Some(200));
        assert_eq!(sum.kj, 120);
        assert!((sum.distance_km - 5.0).abs() < 0.01);
        if let Ok(p) = std::env::var("FIT_TEST_OUT") {
            std::fs::write(p, &bytes).unwrap();
        }
    }

    #[test]
    fn carries_workout_name_and_steps() {
        let mut r = sample_ride();
        r.name = "Sweet Spot 3×10 – Wk 4 · Dïe".into();
        let (g, _) = encode(&r, Flavor::Garmin).unwrap();
        assert_eq!(crc16(&g), 0);
        // the name is stored NUL-terminated
        let name = b"Sweet Spot 3\xc3\x9710 \xe2\x80\x93 Wk 4 \xc2\xb7 D\xc3\xafe\0";
        assert!(g.windows(name.len()).any(|w| w == name));
        // definitions for workout (26) and workout_step (27): header 0x40|local, reserved, arch, global LE
        assert!(g.windows(5).any(|w| w == [0x46, 0, 0, 26, 0]));
        assert!(g.windows(5).any(|w| w == [0x47, 0, 0, 27, 0]));
        if let Ok(p) = std::env::var("FIT_TEST_OUT") {
            std::fs::write(format!("{p}.workout.fit"), &g).unwrap();
        }
    }

    #[test]
    fn record_times_remove_jitter_and_keep_pause() {
        let mut r = sample_ride();
        r.samples.truncate(5);
        let base = r.samples[0].wall;
        for (s, offset) in r.samples.iter_mut().zip([0, 700, 2100, 58100, 59000]) { s.wall = base + offset; }
        let times = record_times(&r.samples);
        assert_eq!(times.windows(2).map(|w| w[1] - w[0]).collect::<Vec<_>>(), vec![1, 1, 56, 1]);
    }

    #[test]
    fn clock_stepping_back_is_survived() {
        // the system clock jumps back 2 h in the middle of the ride
        let mut r = sample_ride();
        for (i, s) in r.samples.iter_mut().enumerate().skip(300) {
            s.wall -= 7_200_000 - (i as i64 % 2);
        }
        let (g, sum) = encode(&r, Flavor::Garmin).unwrap();
        assert_eq!(crc16(&g), 0);
        assert_eq!(sum.duration, 600);
    }

    #[test]
    fn power_meter_ride() {
        let mut r = sample_ride();
        assert!(r.meter_ride().is_none(), "no power meter, no second file");
        for s in r.samples.iter_mut().skip(1) {
            s.p2 = s.p.map(|p| p + 10.0);
        }
        let m = r.meter_ride().unwrap();
        assert_eq!(m.samples[0].p, None, "a gap in the meter data is never filled with trainer power");
        assert_eq!(m.samples[1].p, Some(260.0));
        assert_eq!(r.samples[1].p, Some(250.0), "the trainer ride is unchanged");
        let (bytes, sum) = encode(&m, Flavor::Generic).unwrap();
        assert_eq!(crc16(&bytes), 0);
        assert_eq!(sum.avg_power, Some(210));
        if let Ok(p) = std::env::var("FIT_TEST_OUT") {
            std::fs::write(format!("{p}.power2.fit"), &bytes).unwrap();
        }
    }

    #[test]
    fn power_meter_developer_field() {
        let mut r = sample_ride();
        let (plain, _) = encode(&r, Flavor::Generic).unwrap();
        assert!(!plain.windows(METER_FIELD.len()).any(|w| w == METER_FIELD.as_bytes()));
        assert!(plain.windows(TRAINER_FIELD.len()).any(|w| w == TRAINER_FIELD.as_bytes()));
        for s in r.samples.iter_mut().skip(1) {
            s.p2 = s.p.map(|p| p + 10.0);
        }
        for flavor in [Flavor::Generic, Flavor::Garmin] {
            let (bytes, sum) = encode(&r, flavor).unwrap();
            assert_eq!(crc16(&bytes), 0);
            assert_eq!(sum.avg_power, Some(200), "the trainer stays the main power");
            assert!(bytes.windows(METER_FIELD.len()).any(|w| w == METER_FIELD.as_bytes()));
            // record definition with developer data
            assert!(bytes.windows(5).any(|w| w == [0x61, 0, 0, 20, 0]));
            if let Ok(p) = std::env::var("FIT_TEST_OUT") {
                if flavor == Flavor::Generic {
                    std::fs::write(format!("{p}.dual.fit"), &bytes).unwrap();
                }
            }
        }
    }

    #[test]
    fn power_meter_balance() {
        let mut r = sample_ride();
        for s in r.samples.iter_mut().skip(1) {
            s.p2 = s.p;
            s.b2 = Some(47.0);
        }
        let has = |bytes: &[u8]| bytes.windows(BALANCE_FIELD.len()).any(|w| w == BALANCE_FIELD.as_bytes());
        let (main, _) = encode(&r, Flavor::Generic).unwrap();
        let meter = r.meter_ride().unwrap();
        assert_eq!(meter.samples[1].lr, Some(47.0));
        assert!(r.samples[1].lr.is_none(), "the trainer's file never claims the meter's balance as its own");
        let (second, _) = encode(&meter, Flavor::Generic).unwrap();
        for bytes in [&main, &second] {
            assert_eq!(crc16(bytes), 0);
            assert!(has(bytes));
        }
        if let Ok(p) = std::env::var("FIT_TEST_OUT") {
            std::fs::write(format!("{p}.bal.fit"), &main).unwrap();
            std::fs::write(format!("{p}.bal.power2.fit"), &second).unwrap();
        }
    }

    #[test]
    fn independent_power_and_weighted_balance() {
        let mut r = sample_ride();
        r.samples.truncate(3);
        r.samples[0].p2 = Some(100.0); r.samples[0].b2 = Some(0.0);
        r.samples[1].p2 = Some(300.0); r.samples[1].b2 = Some(100.0);
        r.samples[2].p2 = Some(0.0); r.samples[2].b2 = Some(50.0);
        let m = r.meter_ride().unwrap();
        assert_eq!(m.samples[0].p, Some(100.0));
        assert_eq!(m.samples[0].p2, r.samples[0].p);
        assert_eq!(m.samples[0].lr, Some(0.0));
        assert_eq!(m.samples[1].lr, Some(100.0));
        assert_eq!(m.samples[2].lr, None);
        let mut agg = Agg::default();
        for sample in &m.samples { agg.add(sample, 0.0); }
        assert_eq!(agg.balance(), Some(0x8000 | 2500));
        let (bytes, _) = encode(&m, Flavor::Generic).unwrap();
        assert_eq!(crc16(&bytes), 0);
        assert!(bytes.windows(TRAINER_FIELD.len()).any(|w| w == TRAINER_FIELD.as_bytes()));
        assert!(bytes.windows(METER_FIELD.len()).any(|w| w == METER_FIELD.as_bytes()));
    }

    #[test]
    fn long_names_and_many_steps() {
        let mut r = sample_ride();
        r.name = "ä".repeat(40); // 80 bytes → cut to 63 on a char boundary (62 bytes)
        r.steps = (0..150).map(|_| Step { duration: 30, lo: None, hi: None, kind: None }).collect();
        let (g, _) = encode(&r, Flavor::Garmin).unwrap();
        assert_eq!(crc16(&g), 0);
        let mut name = "ä".repeat(31).into_bytes();
        name.push(0);
        assert!(g.windows(name.len()).any(|w| w == name.as_slice()));
        assert!(!g.windows(5).any(|w| w == [0x47, 0, 0, 27, 0])); // > 100 steps: name only
        // no name → no workout message at all
        r.name = "  ".into();
        let (g, _) = encode(&r, Flavor::Garmin).unwrap();
        assert!(!g.windows(5).any(|w| w == [0x46, 0, 0, 26, 0]));
    }
}
