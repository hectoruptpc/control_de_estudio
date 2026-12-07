'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

interface Estudiante {
  id: number;
  idusuario: string;
  nombre: string;
  carrera: number;
  nombre_carrera: string;
  status: number;
}
interface Seccion {
  id_seccion: number;
  codigo_seccion: string;
  nombre_carrera: string;
  nombre_periodo: string;
  total_est: number;
}
interface Periodo {
  id_periodo: number;
  nombre_periodo: string;
  activo: number;
}
interface Carrera {
  id_carrera: number;
  nombre_carrera: string;
  cod_pensum: string | null;
}

export default function AccionesRapidasPage() {
  const [cedula, setCedula] = useState('');
  const [estudiante, setEstudiante] = useState<Estudiante | null>(null);
  const [secciones, setSecciones] = useState<Seccion[]>([]);
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [carreras, setCarreras] = useState<Carrera[]>([]);
  const [nuevaCarrera, setNuevaCarrera] = useState('');
  const [secOrigen, setSecOrigen] = useState('');
  const [perDestino, setPerDestino] = useState('');
  const [nuevoCod, setNuevoCod] = useState('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  async function cargarCatalogos(ced = '') {
    setLoading(true);
    try {
      const q = ced ? `?cedula=${encodeURIComponent(ced)}` : '';
      const res = await fetch(`/api/acciones-rapidas${q}`);
      const data = await res.json();
      if (!res.ok) {
        setMsg({ type: 'err', text: data.error || 'Error cargando datos' });
        return;
      }
      setSecciones(data.secciones || []);
      setPeriodos(data.periodos || []);
      setCarreras(data.carreras || []);
      if (ced) {
        setEstudiante(data.estudiante || null);
        if (data.estudiante) {
          setNuevaCarrera(String(data.estudiante.carrera || ''));
        } else {
          setMsg({ type: 'err', text: `No se encontró estudiante con cédula ${ced}` });
        }
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    cargarCatalogos();
  }, []);

  async function ejecutarPost(payload: Record<string, unknown>, refrescarCed = false) {
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch('/api/acciones-rapidas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ type: 'err', text: data.error || 'Error ejecutando operación' });
      } else {
        setMsg({ type: 'ok', text: data.message || 'Operación exitosa' });
        await cargarCatalogos(refrescarCed ? cedula : '');
      }
    } finally {
      setLoading(false);
    }
  }

  function imprimirConstancia(tipo: 'buena_conducta' | 'certificacion_gtu' | 'estudios') {
    if (!estudiante) return;
    const hoy = new Date().toLocaleDateString('es-VE', { day: '2-digit', month: 'long', year: 'numeric' });
    const titulos: Record<string, string> = {
      buena_conducta: 'CONSTANCIA DE BUENA CONDUCTA',
      certificacion_gtu: 'CERTIFICACIÓN PARA TRÁMITES UNIVERSITARIOS (GTU)',
      estudios: 'CONSTANCIA DE ESTUDIOS',
    };
    const cuerpos: Record<string, string> = {
      buena_conducta: `ha observado <strong>BUENA CONDUCTA</strong> y cumplimiento de las normas disciplinarias y académicas durante su permanencia en esta Casa de Estudios, no registrando sanciones disciplinarias en su expediente.`,
      certificacion_gtu: `cursante/egresado del Programa de Formación en <strong>${estudiante.nombre_carrera || 'N/A'}</strong>, cuyos datos académicos reposan debidamente verificados en los archivos físicos y digitales de la Dirección de Control de Estudios de esta Institución a los fines del Sistema GTU del MPPEU.`,
      estudios: `es estudiante regular activo del Programa Nacional de Formación en <strong>${estudiante.nombre_carrera || 'N/A'}</strong> en esta Casa de Estudios.`,
    };
    const win = window.open('', '_blank', 'width=820,height=920');
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${titulos[tipo]}</title>
      <style>body{font-family:Georgia,serif;margin:55px;line-height:1.7;color:#111}h2{text-align:center;margin:28px 0;font-size:17px;letter-spacing:.5px}.center{text-align:center}.firma{margin-top:80px;text-align:center}@media print{button{display:none}}</style>
      </head><body>
      <div class="center"><strong>REPÚBLICA BOLIVARIANA DE VENEZUELA</strong><br>UNIVERSIDAD POLITÉCNICA TERRITORIAL DE PUERTO CABELLO (UPTPC)<br>DIRECCIÓN DE CONTROL DE ESTUDIOS</div>
      <h2>${titulos[tipo]}</h2>
      <p>Quien suscribe, <strong>Dra. Zorangel E. Aponte Q.</strong>, titular de la cédula de identidad <strong>V-7.153.528</strong>, Jefa de Control de Estudios de la Universidad Politécnica Territorial de Puerto Cabello (UPTPC), hace constar por medio de la presente que el (la) Ciudadano (a):</p>
      <p class="center" style="font-size:18px;margin:20px 0;"><strong>${estudiante.nombre}</strong></p>
      <p>Titular de la Cédula de Identidad <strong>${estudiante.idusuario}</strong>, estudiante del Programa Nacional de Formación en <strong>${estudiante.nombre_carrera || 'N/A'}</strong>, ${cuerpos[tipo]}</p>
      <p style="margin-top:32px;">Constancia que se expide a petición de parte interesada en Puerto Cabello, el ${hoy}.</p>
      <div class="firma">____________________________________<br><strong>Dra. Zorangel E. Aponte Q.</strong><br>Jefa de Control de Estudios — UPTPC</div>
      <div class="center" style="margin-top:30px;"><button onclick="window.print()" style="padding:8px 20px;font-size:14px;cursor:pointer;">Imprimir / Guardar PDF</button></div>
      </body></html>`);
    win.document.close();
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div>
            <h1 className="text-xl font-extrabold text-blue-950">Acciones Rápidas — Control de Estudios (Turso)</h1>
            <p className="text-xs text-slate-500">Copiar sección, cambiar carrera, activar/desactivar estudiante y constancias Conducta / GTU.</p>
          </div>
          <div className="flex gap-2">
            <Link href="/pnf-certificaciones" className="px-3 py-2 text-xs font-semibold bg-cyan-600 text-white rounded-lg hover:bg-cyan-700">
              Certificaciones y Grados PNF
            </Link>
            <Link href="/admin" className="px-3 py-2 text-xs font-semibold bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200">
              &larr; Volver al Panel
            </Link>
          </div>
        </div>

        {msg && (
          <div className={`p-3 rounded-lg text-sm font-medium border ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-800 border-red-200'}`}>
            {msg.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Gestión rápida de estudiante */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
            <h2 className="font-bold text-blue-950 text-sm uppercase tracking-wide">Gestión Rápida de Estudiante</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setMsg(null);
                cargarCatalogos(cedula);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={cedula}
                onChange={(e) => setCedula(e.target.value)}
                placeholder="Cédula (Ej: 28123456 o V-28123456)"
                className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                required
              />
              <button disabled={loading} type="submit" className="px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-lg hover:bg-blue-800">
                Buscar
              </button>
            </form>

            {estudiante && (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-4">
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <div className="font-bold text-slate-900">{estudiante.nombre}</div>
                    <div className="text-xs text-slate-600">
                      Cédula: <strong>{estudiante.idusuario}</strong> | Carrera: <strong>{estudiante.nombre_carrera || 'No asignada'}</strong>
                    </div>
                  </div>
                  <span className={`px-2.5 py-1 text-xs font-bold rounded-full ${estudiante.status === 1 ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                    {estudiante.status === 1 ? 'ACTIVO' : 'INACTIVO'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => ejecutarPost({ accion: 'toggle_status', id_estudiante: estudiante.id, nuevo_status: estudiante.status === 1 ? 0 : 1 }, true)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${estudiante.status === 1 ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-emerald-600 text-white hover:bg-emerald-700'}`}
                  >
                    {estudiante.status === 1 ? 'Desactivar Alumno' : 'Activar Alumno'}
                  </button>
                  <button type="button" onClick={() => imprimirConstancia('buena_conducta')} className="px-3 py-1.5 text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200 rounded-lg hover:bg-blue-100">
                    Constancia de Conducta
                  </button>
                  <button type="button" onClick={() => imprimirConstancia('certificacion_gtu')} className="px-3 py-1.5 text-xs font-semibold bg-cyan-50 text-cyan-800 border border-cyan-200 rounded-lg hover:bg-cyan-100">
                    Certificación GTU
                  </button>
                  <button type="button" onClick={() => imprimirConstancia('estudios')} className="px-3 py-1.5 text-xs font-semibold bg-slate-100 text-slate-800 border border-slate-300 rounded-lg hover:bg-slate-200">
                    Constancia de Estudios
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    ejecutarPost({ accion: 'cambiar_carrera', id_estudiante: estudiante.id, nueva_carrera: Number(nuevaCarrera) }, true);
                  }}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200"
                >
                  <select
                    value={nuevaCarrera}
                    onChange={(e) => setNuevaCarrera(e.target.value)}
                    className="sm:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    required
                  >
                    <option value="">-- Seleccionar nueva carrera --</option>
                    {carreras.map((c) => (
                      <option key={c.id_carrera} value={c.id_carrera}>
                        {c.nombre_carrera} {c.cod_pensum ? `(${c.cod_pensum})` : ''}
                      </option>
                    ))}
                  </select>
                  <button disabled={loading} type="submit" className="px-3 py-2 text-xs font-bold bg-amber-500 text-white rounded-lg hover:bg-amber-600">
                    Cambiar Carrera
                  </button>
                </form>
              </div>
            )}
          </div>

          {/* Copiar sección */}
          <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-4">
            <h2 className="font-bold text-slate-900 text-sm uppercase tracking-wide">Copiar Sección a Nuevo Período</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ejecutarPost({
                  accion: 'copiar_seccion',
                  id_seccion_origen: Number(secOrigen),
                  id_periodo_destino: Number(perDestino),
                  nuevo_codigo: nuevoCod,
                });
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Sección de Origen</label>
                <select value={secOrigen} onChange={(e) => setSecOrigen(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white" required>
                  <option value="">-- Seleccione una sección --</option>
                  {secciones.map((s) => (
                    <option key={s.id_seccion} value={s.id_seccion}>
                      [{s.nombre_periodo || 'S/P'}] {s.codigo_seccion} — {s.nombre_carrera || ''} ({s.total_est} est.)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Período Destino</label>
                <select value={perDestino} onChange={(e) => setPerDestino(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white" required>
                  <option value="">-- Seleccione período --</option>
                  {periodos.map((p) => (
                    <option key={p.id_periodo} value={p.id_periodo}>
                      {p.nombre_periodo} {p.activo === 1 ? '(ACTIVO)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nuevo Código (opcional)</label>
                <input
                  type="text"
                  value={nuevoCod}
                  onChange={(e) => setNuevoCod(e.target.value)}
                  placeholder="Dejar vacío para mantener código"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <button disabled={loading} type="submit" className="w-full px-4 py-2 text-xs font-bold bg-slate-900 text-white rounded-lg hover:bg-slate-800">
                Copiar Sección y Estudiantes
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
