import { NextRequest, NextResponse } from 'next/server';
import { client } from '@/db';
import { getSession } from '@/lib/auth';

async function requireAdminSession() {
  const session = await getSession();
  if (!session || (!session.roles?.isAdmin && !session.roles?.isSuperUser)) {
    return null;
  }
  return session;
}

export async function GET(req: NextRequest) {
  const session = await requireAdminSession();
  if (!session) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const cedula = (searchParams.get('cedula') || '').trim();

  try {
    const [seccionesRes, periodosRes, carrerasRes] = await Promise.all([
      client.execute(`
        SELECT s.id_seccion, s.codigo_seccion, c.nombre_carrera, p.nombre_periodo,
               (SELECT COUNT(*) FROM estudiante_seccion es WHERE es.id_seccion = s.id_seccion) AS total_est
        FROM secciones s
        LEFT JOIN carreras c ON s.id_carrera = c.id_carrera
        LEFT JOIN periodos_academicos p ON s.id_periodo = p.id_periodo
        ORDER BY p.nombre_periodo DESC, s.codigo_seccion ASC
        LIMIT 300
      `),
      client.execute(`SELECT id_periodo, nombre_periodo, activo FROM periodos_academicos ORDER BY nombre_periodo DESC LIMIT 100`),
      client.execute(`SELECT id_carrera, nombre_carrera, cod_pensum FROM carreras WHERE id_carrera > 0 AND activa = 1 ORDER BY nombre_carrera ASC`),
    ]);

    let estudiante = null;
    if (cedula) {
      const digits = cedula.replace(/[^0-9]/g, '');
      if (digits) {
        const estRes = await client.execute({
          sql: `
            SELECT u.id, u.idusuario, u.username, u.nombre, u.carrera, u.status, u.genero, u.fecha_nac, u.turno,
                   c.nombre_carrera, c.letra_carrera
            FROM users u
            LEFT JOIN carreras c ON (u.carrera = c.id_carrera OR u.carrera = c.cod_carrera)
            WHERE u.estudiante = 1
              AND (u.idusuario = ? OR u.username = ? OR u.username = ? OR u.idusuario = ?)
            LIMIT 1
          `,
          args: [cedula, `V-${digits}`, `E-${digits}`, digits],
        });
        estudiante = estRes.rows[0] || null;
      }
    }

    return NextResponse.json({
      estudiante,
      secciones: seccionesRes.rows,
      periodos: periodosRes.rows,
      carreras: carrerasRes.rows,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error interno';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await requireAdminSession();
  if (!session) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const accion = String(body.accion || '');

    if (accion === 'copiar_seccion') {
      const idSeccionOrigen = Number(body.id_seccion_origen || 0);
      const idPeriodoDestino = Number(body.id_periodo_destino || 0);
      const nuevoCodigo = String(body.nuevo_codigo || '').trim();

      if (!idSeccionOrigen || !idPeriodoDestino) {
        return NextResponse.json({ error: 'Debe seleccionar sección origen y período destino' }, { status: 400 });
      }

      const origRes = await client.execute({
        sql: `SELECT * FROM secciones WHERE id_seccion = ? LIMIT 1`,
        args: [idSeccionOrigen],
      });
      const secOrig = origRes.rows[0];
      if (!secOrig) {
        return NextResponse.json({ error: 'Sección origen no encontrada' }, { status: 404 });
      }

      const codDestino = nuevoCodigo || String(secOrig.codigo_seccion);
      const idCarrera = Number(secOrig.id_carrera);
      const idTrayecto = Number(secOrig.id_trayecto);
      const capMax = Number(secOrig.capacidad_maxima || 35);

      const chkDest = await client.execute({
        sql: `SELECT id_seccion FROM secciones WHERE codigo_seccion = ? AND id_carrera = ? AND id_periodo = ? LIMIT 1`,
        args: [codDestino, idCarrera, idPeriodoDestino],
      });

      let idSeccionDestino = chkDest.rows[0] ? Number(chkDest.rows[0].id_seccion) : 0;
      if (!idSeccionDestino) {
        const insDest = await client.execute({
          sql: `INSERT INTO secciones (codigo_seccion, id_carrera, id_trayecto, id_periodo, capacidad_maxima, estatus, status) VALUES (?, ?, ?, ?, ?, 'activa', 'Aprobada')`,
          args: [codDestino, idCarrera, idTrayecto, idPeriodoDestino, capMax],
        });
        idSeccionDestino = Number(insDest.lastInsertRowid || 0);
      }

      const hoy = new Date().toISOString().slice(0, 10);
      const copyRes = await client.execute({
        sql: `
          INSERT OR IGNORE INTO estudiante_seccion (id_usuario, id_seccion, fecha_inscripcion, estatus)
          SELECT id_usuario, ?, ?, 'activo'
          FROM estudiante_seccion
          WHERE id_seccion = ? AND (estatus = 'activo' OR estatus IS NULL)
        `,
        args: [idSeccionDestino, hoy, idSeccionOrigen],
      });

      return NextResponse.json({
        ok: true,
        message: `Sección ${codDestino} lista en el período destino. Estudiantes copiados: ${copyRes.rowsAffected}.`,
        copiados: copyRes.rowsAffected,
      });
    }

    if (accion === 'cambiar_carrera') {
      const idEstudiante = Number(body.id_estudiante || 0);
      const nuevaCarrera = Number(body.nueva_carrera || 0);
      if (!idEstudiante || !nuevaCarrera) {
        return NextResponse.json({ error: 'Datos incompletos' }, { status: 400 });
      }

      const estRes = await client.execute({
        sql: `
          SELECT u.id, u.idusuario, u.nombre, u.genero, u.fecha_nac, u.turno, c.letra_carrera AS letra_ant
          FROM users u
          LEFT JOIN carreras c ON u.carrera = c.id_carrera
          WHERE u.id = ? LIMIT 1
        `,
        args: [idEstudiante],
      });
      const est = estRes.rows[0];
      const carRes = await client.execute({
        sql: `SELECT id_carrera, nombre_carrera, letra_carrera FROM carreras WHERE id_carrera = ? LIMIT 1`,
        args: [nuevaCarrera],
      });
      const newCar = carRes.rows[0];
      if (!est || !newCar) {
        return NextResponse.json({ error: 'Estudiante o carrera no encontrados' }, { status: 404 });
      }

      await client.execute({
        sql: `UPDATE users SET carrera = ? WHERE id = ?`,
        args: [nuevaCarrera, idEstudiante],
      });

      const cedDig = String(est.idusuario || '').replace(/[^0-9]/g, '');
      const sexo = String(est.genero || '').toLowerCase().startsWith('fem') ? '2' : '1';
      const now = new Date();
      await client.execute({
        sql: `
          INSERT INTO pnf_cambio_carrera (cedula, nombre, sexo, fechanac, edad, tipingreso, ingreso, turno, fecha, hora, carrera_anterior, carrera_destino, usuario)
          VALUES (?, ?, ?, ?, 0, '', '', ?, ?, ?, ?, ?, ?)
        `,
        args: [
          cedDig,
          String(est.nombre || ''),
          sexo,
          String(est.fecha_nac || ''),
          String(est.turno || 'Diurno'),
          now.toISOString().slice(0, 10),
          now.toTimeString().slice(0, 8),
          String(est.letra_ant || ''),
          String(newCar.letra_carrera || ''),
          session.username,
        ],
      }).catch(() => {});

      return NextResponse.json({
        ok: true,
        message: `Carrera actualizada a ${String(newCar.nombre_carrera)}.`,
      });
    }

    if (accion === 'toggle_status') {
      const idEstudiante = Number(body.id_estudiante || 0);
      const nuevoStatus = Number(body.nuevo_status) === 1 ? 1 : 0;
      if (!idEstudiante) {
        return NextResponse.json({ error: 'ID de estudiante requerido' }, { status: 400 });
      }
      await client.execute({
        sql: `UPDATE users SET status = ? WHERE id = ? AND estudiante = 1`,
        args: [nuevoStatus, idEstudiante],
      });
      return NextResponse.json({
        ok: true,
        message: nuevoStatus ? 'Estudiante ACTIVADO correctamente.' : 'Estudiante DESACTIVADO correctamente.',
      });
    }

    return NextResponse.json({ error: 'Acción no válida' }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error interno';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
