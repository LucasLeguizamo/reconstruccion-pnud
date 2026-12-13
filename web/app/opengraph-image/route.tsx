import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

// Formato de presentación documentado en PARAMETROS §23.
const size = { width: 1200, height: 630 };

// Ruta explícita: sin SITE_URL no se deben generar etiquetas sociales con localhost.
export async function GET() {
  const logo = `data:image/png;base64,${(await readFile(join(process.cwd(), 'public', 'logo.png'))).toString('base64')}`;
  return new ImageResponse(
    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: '100%', height: '100%', padding: '72px', background: '#0a1c33', color: 'white', fontFamily: 'sans-serif' }}>
      <div style={{ display: 'flex', fontSize: 28, color: '#9ed5ed' }}>Proyecto del hackathon PNUD × ClickHouse</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 28 }}>
          <img src={logo} width={120} height={120} alt="" style={{ background: 'white', borderRadius: 28, padding: 10 }} />
          <div style={{ display: 'flex', fontSize: 76, fontWeight: 700 }}>Control Previo</div>
        </div>
        <div style={{ display: 'flex', fontSize: 42 }}>Control previo del gasto de emergencias</div>
      </div>
      <div style={{ display: 'flex', fontSize: 28, color: '#9ed5ed' }}>Cupos por rubro · Libro auditable · SECOP II</div>
    </div>,
    size,
  );
}
