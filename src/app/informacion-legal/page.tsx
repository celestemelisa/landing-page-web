import type { Metadata } from 'next';
import Link from 'next/link';
import { Footer } from '@/components/Footer';
import { legalInfo, siteBrand } from '@/content/landing';

// Sin robots: la página se indexa a propósito (el revisor de Meta la tiene que poder encontrar). El meta-tag de
// la verificación del dominio llega del layout.
export const metadata: Metadata = {
  title: legalInfo.metaTitle,
  description: legalInfo.metaDescription,
};

/** Quién es el titular de la marca. Estática, como la home, con su barra y su pie. */
export default function LegalInfoPage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <a href="#contenido" className="skip-link">
        {siteBrand.skipToContent}
      </a>

      <header className="border-b border-white/15">
        <div className="mx-auto flex h-20 max-w-[1440px] items-center px-5 sm:h-[5.5rem] sm:px-10 lg:px-14">
          <Link
            href="/"
            aria-label="Agent Crew, volver al inicio"
            className="font-display text-sm font-semibold tracking-[0.08em] whitespace-nowrap text-white uppercase sm:text-[15px]"
          >
            {siteBrand.name}
          </Link>
        </div>
      </header>

      <main id="contenido" className="mx-auto w-full max-w-[1440px] flex-1 px-5 py-20 sm:px-10 sm:py-28 lg:px-14">
        <h1 className="font-display text-3xl font-medium tracking-tight text-balance text-white sm:text-4xl">
          {legalInfo.title}
        </h1>

        <dl className="mt-12 grid max-w-[880px] gap-y-6 border-y border-white/15 py-8 sm:grid-cols-[220px_1fr] sm:gap-x-8">
          {legalInfo.facts.map((fact) => (
            <div key={fact.label} className="sm:contents">
              <dt className="text-sm font-medium text-ink-muted sm:pt-0.5">{fact.label}</dt>
              <dd className="mt-1 text-base text-white sm:mt-0">{fact.value}</dd>
            </div>
          ))}
        </dl>

        <p className="mt-12 max-w-[68ch] text-base leading-[1.65] text-ink-muted">{legalInfo.statement}</p>
        <p className="mt-5 max-w-[68ch] text-base leading-[1.65] text-ink-muted">
          {legalInfo.contact.before}
          <Link
            href="/#contacto"
            className="text-white underline decoration-white/40 underline-offset-4 hover:decoration-white"
          >
            {legalInfo.contact.link}
          </Link>
          {legalInfo.contact.after}
        </p>

        <Link href="/" className="btn mt-10">
          {legalInfo.backLink}
        </Link>
      </main>

      <Footer />
    </div>
  );
}
