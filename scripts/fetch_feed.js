// scripts/fetch_feed.js
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// 8 大香港主流媒體 RSS / Atom 來源清單
const NEWS_SOURCES = [
  {
    id: 'hk01',
    label: '香港01',
    color: '#0A84FF',
    urls: ['https://www.hk01.com/rss/latest', 'https://www.hk01.com/rss/hot', 'https://www.hk01.com/rss/zone/1']
  },
  {
    id: 'oncc',
    label: '東網 on.cc',
    color: '#FF3B30',
    urls: ['https://hk.on.cc/hk/news/rss.xml', 'https://hk.on.cc/hk/bkn/rss.xml']
  },
  {
    id: 'stheadline',
    label: '星島日報',
    color: '#FF9F0A',
    urls: ['https://std.stheadline.com/rss/realtime/hk.xml', 'https://www.stheadline.com/rss']
  },
  {
    id: 'headline',
    label: '頭條日報',
    color: '#FFD60A',
    urls: ['https://hd.stheadline.com/rss/news/realtime/hk/', 'https://www.stheadline.com/realtime/hk/rss']
  },
  {
    id: 'am730',
    label: 'am730',
    color: '#30D158',
    urls: ['https://www.am730.com.hk/rss/news', 'https://www.am730.com.hk/rss']
  },
  {
    id: 'rthk',
    label: '香港電台 RTHK',
    color: '#64D2FF',
    urls: ['https://rthk.hk/rthk/news/rss/c_expressnews_clocal.xml', 'https://rthk.hk/rthk/news/rss/c_expressnews_cinternational.xml']
  },
  {
    id: 'hket',
    label: '香港經濟日報',
    color: '#5E5CE6',
    urls: ['https://www.hket.com/rss/hongkong', 'https://www.hket.com/rss/finance']
  },
  {
    id: 'mingpao',
    label: '明報',
    color: '#BF5AF2',
    urls: ['https://news.mingpao.com/rss/ins/s00001.xml', 'https://news.mingpao.com/rss/pns/s00001.xml']
  }
];

// 香港主要區域座標（供預設天氣分流）
const HK_DISTRICTS = [
  { id: 'tsw', name: '天水圍', lat: 22.4576, lng: 114.0033 },
  { id: 'qeh', name: '油麻地/伊院', lat: 22.3085, lng: 114.1755 },
  { id: 'tm',  name: '屯門', lat: 22.3934, lng: 113.9754 },
  { id: 'yl',  name: '元朗', lat: 22.4461, lng: 114.0353 },
  { id: 'tw',  name: '荃灣', lat: 22.3713, lng: 114.1145 },
  { id: 'cen', name: '中環', lat: 22.2819, lng: 114.1590 }
];

function cleanHtml(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchText(url, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; HKNewsWeatherBot/1.0)',
        'Accept': 'application/rss+xml, application/xml, text/xml, text/plain, application/json, */*'
      }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function parseRssItems(xmlText, source) {
  const items = [];
  const itemMatches = xmlText.match(/<(item|entry)[\s\S]*?<\/\1>/gi) || [];

  for (const block of itemMatches) {
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkHrefMatch = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
    const linkTagMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const dateMatch = block.match(/<(pubDate|published|updated|dc:date)[^>]*>([\s\S]*?)<\/\1>/i);
    const descMatch = block.match(/<(description|summary)[^>]*>([\s\S]*?)<\/\1>/i);

    const title = cleanHtml(titleMatch ? titleMatch[1] : '');
    const link = cleanHtml(linkHrefMatch ? linkHrefMatch[1] : (linkTagMatch ? linkTagMatch[1] : ''));
    const rawDate = cleanHtml(dateMatch ? dateMatch[2] : '');
    const summary = cleanHtml(descMatch ? descMatch[2] : '').slice(0, 120);

    const ts = rawDate ? Date.parse(rawDate) : Date.now();
    const pubDate = Number.isNaN(ts) ? Date.now() : ts;

    if (title && title.length >= 4 && /^https?:\/\//i.test(link)) {
      items.push({
        id: `${source.id}::${link}`,
        sourceId: source.id,
        sourceName: source.label,
        sourceColor: source.color,
        title,
        summary,
        link,
        pubDate
      });
    }
  }
  return items.slice(0, 20);
}

async function fetchAllNews() {
  const allMap = new Map();
  const status = {};

  await Promise.all(
    NEWS_SOURCES.map(async (src) => {
      let grabbed = [];
      for (const u of src.urls) {
        try {
          const xml = await fetchText(u, 9000);
          const parsed = parseRssItems(xml, src);
          if (parsed.length > 0) {
            grabbed = parsed;
            break;
          }
        } catch {}
      }
      status[src.id] = grabbed.length;
      grabbed.forEach((item) => allMap.set(item.id, item));
    })
  );

  const items = Array.from(allMap.values())
    .sort((a, b) => b.pubDate - a.pubDate)
    .slice(0, 180);

  return {
    updatedAt: new Date().toISOString(),
    total: items.length,
    sourceCounts: status,
    items
  };
}

async function fetchAirportTaf() {
  const candidates = [
    'https://aviationweather.gov/api/data/taf?ids=VHHH&format=raw',
    'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=taf&lang=tc'
  ];

  for (const url of candidates) {
    try {
      const raw = await fetchText(url, 9000);
      const match = raw.match(/TAF\s+VHHH[\s\S]*?=/i);
      if (match) {
        return match[0].replace(/\s+/g, ' ').trim();
      }
    } catch {}
  }
  return '';
}

async function fetchHkoWarnings() {
  try {
    const raw = await fetchText('https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=warnsum&lang=tc', 8000);
    const json = JSON.parse(raw);
    return Object.values(json || {}).map((w) => ({
      name: w.name || '',
      code: w.code || '',
      actionCode: w.actionCode || '',
      issueTime: w.issueTime || ''
    }));
  } catch {
    return [];
  }
}

async function fetchAllWeather() {
  const districtsData = {};

  await Promise.all(
    HK_DISTRICTS.map(async (d) => {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${d.lat}&longitude=${d.lng}&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m,wind_direction_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant&timezone=Asia%2FHong_Kong`;
      try {
        const txt = await fetchText(url, 10000);
        const json = JSON.parse(txt);
        districtsData[d.id] = {
          id: d.id,
          name: d.name,
          lat: d.lat,
          lng: d.lng,
          current: json.current,
          daily: json.daily,
          hourly: json.hourly
        };
      } catch {}
    })
  );

  const [tafRaw, warnings] = await Promise.all([fetchAirportTaf(), fetchHkoWarnings()]);

  return {
    updatedAt: new Date().toISOString(),
    warnings,
    tafRaw,
    districts: districtsData
  };
}

async function main() {
  console.log('Fetching HK News & Weather...');
  const [newsPayload, weatherPayload] = await Promise.all([fetchAllNews(), fetchAllWeather()]);

  // 若某次新聞抓取因網絡波動為 0，保留舊檔避免覆蓋成空白
  const newsFile = path.join(DATA_DIR, 'news.json');
  if (newsPayload.total > 0 || !fs.existsSync(newsFile)) {
    fs.writeFileSync(newsFile, JSON.stringify(newsPayload, null, 2), 'utf8');
  }

  const weatherFile = path.join(DATA_DIR, 'weather.json');
  if (Object.keys(weatherPayload.districts).length > 0 || !fs.existsSync(weatherFile)) {
    fs.writeFileSync(weatherFile, JSON.stringify(weatherPayload, null, 2), 'utf8');
  }

  console.log('Done:', newsPayload.sourceCounts, 'Taf len:', weatherPayload.tafRaw.length);
}

main();
