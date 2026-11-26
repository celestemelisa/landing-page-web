'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { hero } from '@/content/landing';
import { PauseIcon, PlayIcon } from './icons';

interface BackgroundVideoControls {
  paused: boolean;
  toggle: () => void;
}

const BackgroundVideoContext = createContext<BackgroundVideoControls | null>(null);

/**
 * El video de fondo (Kling), fijo detrás de toda la página, con su degradado: cada sección lo tapa con su fondo
 * semitransparente. Arranca solo y sin sonido; con "reducir movimiento" no arranca (se ve el poster). Su botón
 * (`VideoToggle`) está en la barra, por eso el estado se comparte por contexto.
 */
export function BackgroundVideoProvider({ children }: { children: ReactNode }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const userPausedRef = useRef(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    video.muted = true;
    video.defaultMuted = true;
    video.volume = 0;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const syncMotionPreference = () => {
      if (motionQuery.matches) {
        video.pause();
        setPaused(true);
      } else if (!userPausedRef.current) {
        video.play().catch(() => {});
        setPaused(false);
      }
    };

    syncMotionPreference();
    motionQuery.addEventListener('change', syncMotionPreference);

    // Con la pestaña en segundo plano o el video fuera de la pantalla, no gasta: se pausa y vuelve solo.
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (!entry.isIntersecting) {
          video.pause();
        } else if (!userPausedRef.current && !motionQuery.matches) {
          video.play().catch(() => {});
        }
      },
      { threshold: 0.05 },
    );
    observer.observe(video);

    return () => {
      motionQuery.removeEventListener('change', syncMotionPreference);
      observer.disconnect();
    };
  }, []);

  const toggle = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      userPausedRef.current = false;
      video.muted = true;
      video.play().catch(() => {});
      setPaused(false);
    } else {
      userPausedRef.current = true;
      video.pause();
      setPaused(true);
    }
  }, []);

  return (
    <BackgroundVideoContext value={{ paused, toggle }}>
      <video
        ref={videoRef}
        className="pointer-events-none fixed inset-0 z-0 h-full w-full object-cover object-center opacity-55"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        poster={hero.video.poster}
        aria-hidden="true"
      >
        <source src={hero.video.mp4} type="video/mp4" />
      </video>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-black/70 via-black/45 to-black/80"
      />
      {children}
    </BackgroundVideoContext>
  );
}

/** Pausar o reproducir el video de fondo (WCAG 2.2.2). Fuera del provider no se muestra. */
export function VideoToggle() {
  const controls = useContext(BackgroundVideoContext);
  if (!controls) return null;
  return (
    <button
      type="button"
      onClick={controls.toggle}
      aria-label={controls.paused ? hero.video.playLabel : hero.video.pauseLabel}
      className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/45 bg-black/55 text-white transition-colors hover:border-white hover:bg-white hover:text-black"
    >
      {controls.paused ? <PlayIcon className="h-4 w-4" /> : <PauseIcon className="h-4 w-4" />}
    </button>
  );
}
