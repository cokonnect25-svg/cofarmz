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

export default function WeatherFarmer({ children, position, live }: { children: React.ReactNode; position: Position | null; live: boolean }) {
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

  const [weather, setWeather] = useState(false);
  const [paused, setPaused] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setPaused(motion.matches);
    update();
    motion.addEventListener('change', update);
    return () => motion.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (paused || focused || locationState === 'busy') return;
    const timer = window.setTimeout(() => setWeather(!weather), weather ? 9000 : 5500);
    return () => window.clearTimeout(timer);
  }, [weather, paused, focused, locationState, message]);

  return (
    <div role="region" aria-label="Community and weather" aria-roledescription="carousel">
      <div className={styles.viewport} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
        <div className={styles.slide} inert={weather} data-visible={!weather}>
          {children}
        </div>
        <aside aria-label="Local weather" inert={!weather} data-visible={weather} className={styles.slide}>
          <div className={styles.scene} key={String(weather) + message}>
            <svg aria-hidden="true" viewBox="0 0 887 1774" className={styles.farmer}>
              <image href="/assets/weather-farmer.png" width="887" height="1774" />
              <g className={styles.mouth}>
                <path fill="#54211b" d="M442 309Q480 325 516 303Q489 346 442 309"/>
                <path fill="#fff7ed" d="M442 309Q480 322 516 303Q487 330 442 309"/>
                <path fill="#e77768" d="M465 322Q482 317 498 321Q484 332 465 322"/>
              </g>
            </svg>
            <div className={styles.bubble}>
              <div className="text-xs font-bold text-green-700">{live || device ? 'Near you' : area ? 'Profile location' : 'Local weather'} · Today</div>
              <p aria-live="polite" aria-atomic="true" className="my-1 text-sm font-bold leading-snug sm:text-lg">
                <span key={message}>
                  {message.split(' ').map((word, i) => <span className={styles.word} key={i} style={{ animationDelay: 700 + i * 95 + 'ms' }}>{word} </span>)}
                </span>
              </p>
              {result?.failed ? <button onClick={() => { setReport(undefined); setRetry(n => n + 1); }}>Try again</button>
                : area ? <a className="text-xs text-green-800 underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>
                : <button disabled={locationState === 'busy'} onClick={locate}>Use my location</button>}
            </div>
          </div>
        </aside>
      </div>
      <div className="mt-3 flex items-center justify-center gap-1">
        {['Community quote', 'Local weather'].map((label, index) => (
          <button key={label} aria-label={label} aria-pressed={weather === Boolean(index)}
            className={styles.dot} onClick={() => setWeather(Boolean(index))} />
        ))}
        <button aria-label={paused ? 'Resume slideshow' : 'Pause slideshow'}
          className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20"
          onClick={() => setPaused(value => !value)}>
          <i aria-hidden="true" className={paused ? 'ph-fill ph-play' : 'ph-fill ph-pause'} />
        </button>
      </div>
    </div>
  );
}
