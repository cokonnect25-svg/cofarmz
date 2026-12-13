'use client';

import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { getBrowserPosition } from '@/lib/browser-location';
import styles from './WeatherFarmer.module.css';

type Position = { latitude?: number | string; longitude?: number | string };
type Report = { area: string; message: string; failed?: boolean };

function areaFor(position: Position | null) {
  const lat = Number(position?.latitude ?? NaN);
  const lon = Number(position?.longitude ?? NaN);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (!lat && !lon)) return '';
  return 'latitude=' + lat.toFixed(2) + '&longitude=' + lon.toFixed(2);
}

function describe(code: number) {
  if (code === 0) return 'Clear skies';
  if (code === 1) return 'Mostly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Cloudy';
  if (code === 45 || code === 48) return 'Foggy';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if ([71,73,75,77,85,86].includes(code)) return 'Snow';
  if ([80,81,82].includes(code)) return 'Rain showers';
  if ([95,96,99].includes(code)) return 'Thunderstorms';
  return 'Local weather';
}

export default function WeatherFarmer({ position, live }: { position: Position | null; live: boolean }) {
  const [device, setDevice] = useState<Position | null>(null);
  const [locationState, setLocationState] = useState<'idle' | 'busy' | 'error'>('idle');
  const [report, setReport] = useState<Report>();
  const [retry, setRetry] = useState(0);
  const area = areaFor(device || position);

  async function locate() {
    setLocationState('busy');
    try {
      const pos = Capacitor.isNativePlatform()
        ? await (await import('@capacitor/geolocation')).Geolocation.getCurrentPosition({ timeout: 15000 })
        : await getBrowserPosition();
      if (!areaFor(pos.coords)) throw new Error('Invalid location');
      setDevice(pos.coords);
      setLocationState('idle');
    } catch {
      setLocationState('error');
    }
  }

  useEffect(() => {
    if (!area) return;
    let active = true;
    let controller: AbortController;
    async function refresh() {
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch('https://api.open-meteo.com/v1/forecast?' + area +
          '&current=temperature_2m,weather_code&daily=precipitation_probability_max&timezone=auto&forecast_days=1',
          { signal: controller.signal });
        if (!response.ok) throw new Error('Forecast unavailable');
        const { current, daily } = await response.json();
        const temp = current?.temperature_2m;
        const chance = daily?.precipitation_probability_max?.[0];
        if (!Number.isFinite(temp) || !Number.isInteger(current?.weather_code)) throw new Error('Incomplete forecast');
        const outlook = !Number.isFinite(chance) ? '' : chance >= 60
          ? ' Keep an umbrella handy! Rain chances reach ' + chance + '% today.'
          : ' Rain chances peak at ' + chance + '% today.';
        if (active) setReport({ area, message: describe(current.weather_code) + ', ' + Math.round(temp) + '°C right now.' + outlook });
      } catch {
        if (active) setReport({ area, failed: true, message: 'I couldn’t get the weather just now.' });
      } finally {
        window.clearTimeout(timeout);
      }
    }
    refresh();
    const timer = window.setInterval(refresh, 15 * 60 * 1000);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [area, retry]);

  const result = report?.area === area ? report : undefined;
  const message = result?.message || (area ? 'Checking the skies…' :
    locationState === 'busy' ? 'Finding your location…' :
    locationState === 'error' ? 'Allow location access or set your location in My Profile.' :
    'What’s the weather on your farm today?');
  return (
    <aside aria-label="Local weather" className="flex items-center gap-2">
      <svg key={message} aria-hidden="true" viewBox="0 0 120 150" className="w-[30%] max-w-[145px] shrink-0">
        <defs>
          <linearGradient id="shirt" x2="1" y2="1"><stop stopColor="#a3e635"/><stop offset="1" stopColor="#15803d"/></linearGradient>
          <linearGradient id="skin" x2=".3" y2="1"><stop stopColor="#ffbe79"/><stop offset="1" stopColor="#ca6128"/></linearGradient>
        </defs>
        <circle cx="57" cy="91" r="55" fill="#d9f99d"/>
        <path fill="url(#shirt)" d="M9 117Q15 91 51 90Q91 85 104 120A56 56 0 0 1 9 117"/>
        <path fill="#b75727" d="M45 77H74V99L60 112L45 98Z"/>
        <path fill="#166534" d="M44 89L60 111L39 105L33 97ZM74 89L60 111L82 103L81 94Z"/>
        <path fill="#fff2cb" d="M34 93Q22 95 20 130L36 142Q34 107 43 90Z"/>
        <path stroke="#b77925" strokeWidth="2" d="M21 124L35 134M22 120L35 130"/>
        <g transform="rotate(-9 60 50)">
          <path fill="#f6b63e" d="M24 44Q28 3 59 4T95 44"/>
          <path fill="#228448" d="M26 29Q60 23 93 29L96 40H24Z"/>
          <ellipse cx="59" cy="46" rx="58" ry="18" fill="#ad591b" stroke="#ffcc58" strokeWidth="6"/>
        </g>
        <path fill="#291916" d="M31 65Q14 36 55 31Q96 21 94 58L48 82Z"/>
        <path fill="url(#skin)" d="M39 57Q37 36 74 37Q94 36 94 68Q97 93 69 95Q50 95 41 77Q24 76 29 62Q32 57 39 62Z"/>
        <path fill="#291916" d="M37 68Q19 41 52 33Q84 21 93 42Q77 35 70 43Q56 54 49 46L43 69Z"/>
        <path stroke="#361e16" strokeWidth="4" strokeLinecap="round" fill="none" d="M52 56Q59 51 65 54M77 53Q83 50 88 54"/>
        {[60,83].map(x => <g key={x}><ellipse cx={x} cy="62" rx="6" ry="5" fill="white"/><circle cx={x+2} cy="62" r="4" fill="#281712"/><circle cx={x+3} cy="60" r="1.4" fill="white"/></g>)}
        <path fill="#b45323" d="M72 58L78 69L70 70Z"/>
        <g className={styles.mouth}>
          <path fill="#591f18" d="M58 77Q72 81 86 75Q77 98 58 77"/>
          <path fill="white" d="M60 77Q72 80 84 76Q75 86 60 77"/>
        </g>
        <path fill="#291916" d="M72 72Q79 67 91 76Q86 80 72 76Q61 83 51 77Q64 68 72 72"/>
        <path fill="url(#skin)" stroke="#aa511d" d="M83 118L95 107L98 93Q100 88 103 93L104 101L115 96Q121 96 116 103L111 107Q115 116 104 120L94 129Q84 134 83 118"/>
      </svg>
      <div className={styles.bubble}>
        <div className="text-xs font-bold text-green-700">{live || device ? 'Near you' : area ? 'Profile location' : 'Local weather'} · Today</div>
        <p aria-live="polite" aria-atomic="true" className="my-1 text-sm font-bold leading-snug sm:text-lg">
          <span key={message}>
            {message.split(' ').map((word, i) => <span className={styles.word} key={i} style={{ animationDelay: i * 95 + 'ms' }}>{word} </span>)}
          </span>
        </p>
        {result?.failed ? <button onClick={() => { setReport(undefined); setRetry(n => n + 1); }}>Try again</button>
          : area ? <a className="text-xs text-green-800 underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>
          : <button disabled={locationState === 'busy'} onClick={locate}>Use my location</button>}
      </div>
    </aside>
  );
}
