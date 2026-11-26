import type { Metadata, Viewport } from 'next';
import { DM_Sans, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

// Variables: sin weight, cada familia trae todos sus pesos. Plus Jakarta Sans para los títulos y DM Sans (con su
// tamaño óptico) para el resto.
const jakarta = Plus_Jakarta_Sans({
  variable: '--font-jakarta',
  subsets: ['latin'],
});

const dmSans = DM_Sans({
  variable: '--font-dm-sans',
  subsets: ['latin'],
  axes: ['opsz'],
});

const description =
  'Agentes de IA para empresas, implementados por etapas con una persona de nuestro equipo acompañando cada paso.';

export const metadata: Metadata = {
  title: 'Agent Crew — Agentes de IA para empresas',
  description,
  openGraph: {
    title: 'Agent Crew — Agentes de IA para empresas',
    description,
    type: 'website',
  },
  // La verificación del dominio en Meta (Business Manager). Tiene que estar en el <head> del HTML del
  // servidor: la página es estática, así que va en el prerender. Sacarla desverifica el dominio.
  verification: {
    other: { 'facebook-domain-verification': 'x663mpar6pzl3iao7jkgezd8vakano' },
  },
};

export const viewport: Viewport = {
  themeColor: '#000000',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="es-AR" className={`${jakarta.variable} ${dmSans.variable}`}>
      <body className="min-h-screen bg-canvas font-sans text-ink antialiased selection:bg-white selection:text-black">
        {children}
      </body>
    </html>
  );
}
