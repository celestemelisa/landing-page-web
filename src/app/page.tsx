import { BackgroundVideoProvider } from '@/components/BackgroundVideo';
import { Benefits } from '@/components/Benefits';
import { Calculator } from '@/components/Calculator';
import { Contact } from '@/components/Contact';
import { Footer } from '@/components/Footer';
import { Hero } from '@/components/Hero';
import { Methodology } from '@/components/Methodology';
import { Modules } from '@/components/Modules';
import { Stages } from '@/components/Stages';
import { TopBar } from '@/components/TopBar';
import { siteBrand } from '@/content/landing';

/**
 * La landing completa, estática: lo único que llega al servidor es el envío del formulario. El video del inicio
 * queda fijo detrás de toda la página, y cada sección lo tapa con su fondo semitransparente. El logo apunta a
 * #inicio, que es esta página entera: vuelve arriba de todo.
 */
export default function LandingPage() {
  return (
    <div id="inicio" className="min-h-screen bg-canvas text-ink">
      <a href="#contenido" className="skip-link">
        {siteBrand.skipToContent}
      </a>

      <BackgroundVideoProvider>
        <TopBar />

        <Hero />

        <main id="contenido">
          <Methodology />
          <Modules />
          <Benefits />
          <Stages />
          <Calculator />
          <Contact />
        </main>

        <Footer />
      </BackgroundVideoProvider>
    </div>
  );
}
