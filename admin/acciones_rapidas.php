<?php
/**
 * Módulo de Acciones Rápidas de Control de Estudios (equivalente modernizado del sistema anterior):
 * - Copiar Sección a un nuevo período académico
 * - Cambiar Carrera de un estudiante (con registro en pnf_cambio_carrera)
 * - Activar / Desactivar Estudiante por cédula
 * - Emisión rápida de Constancia de Buena Conducta y Certificación GTU
 */
require_once __DIR__ . '/../funciones/functions.php';

if (!isLoggedIn()) {
    $_SESSION['msg'] = "Debe iniciar sesión primero";
    header('Location: ../login.php');
    exit;
}

$perfilActual = $_SESSION['current_profile'] ?? 'admin';
if (!in_array($perfilActual, ['admin', 'super_user'], true) || (!isAdmin() && !isSuperUser())) {
    $_SESSION['error'] = "Acceso denegado: Se requieren privilegios administrativos";
    header('Location: ../' . $perfilActual . '/home.php');
    exit;
}

$mensaje = '';
$tipoMensaje = 'info';
$estudianteEncontrado = null;
$cedulaBusqueda = trim($_REQUEST['cedula'] ?? '');

// Helper local para buscar estudiante por cédula exacta o parcial
$buscarEstPorCedula = function (string $ced) use ($db): ?array {
    $digits = preg_replace('/[^0-9]/', '', $ced);
    if ($digits === '') return null;
    $stmt = $db->prepare("
        SELECT u.id, u.idusuario, u.username, u.nombre, u.carrera, u.status, u.genero, u.fecha_nac, u.turno,
               c.nombre_carrera, c.letra_carrera
        FROM users u
        LEFT JOIN carreras c ON (u.carrera = c.id_carrera OR u.carrera = c.cod_carrera)
        WHERE u.estudiante = 1
          AND (u.idusuario = ? OR u.username = ? OR u.username = ? OR u.idusuario = ?)
        LIMIT 1
    ");
    $vCed = 'V-' . $digits;
    $eCed = 'E-' . $digits;
    $stmt->bind_param("ssss", $ced, $vCed, $eCed, $digits);
    $stmt->execute();
    $row = $stmt->get_result()->fetch_assoc();
    $stmt->close();
    return $row ?: null;
};

// Procesar acciones POST
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $accion = $_POST['accion'] ?? '';

    if ($accion === 'copiar_seccion') {
        $idSeccionOrigen = intval($_POST['id_seccion_origen'] ?? 0);
        $idPeriodoDestino = intval($_POST['id_periodo_destino'] ?? 0);
        $nuevoCodigo = trim($_POST['nuevo_codigo'] ?? '');

        if ($idSeccionOrigen <= 0 || $idPeriodoDestino <= 0) {
            $mensaje = "Debe seleccionar la sección de origen y el período de destino.";
            $tipoMensaje = 'danger';
        } else {
            $stmtOrig = $db->prepare("SELECT * FROM secciones WHERE id_seccion = ? LIMIT 1");
            $stmtOrig->bind_param("i", $idSeccionOrigen);
            $stmtOrig->execute();
            $secOrig = $stmtOrig->get_result()->fetch_assoc();
            $stmtOrig->close();

            if (!$secOrig) {
                $mensaje = "No se encontró la sección de origen.";
                $tipoMensaje = 'danger';
            } else {
                $codDestino = $nuevoCodigo !== '' ? $nuevoCodigo : $secOrig['codigo_seccion'];
                $idCarrera = (int)$secOrig['id_carrera'];
                $idTrayecto = (int)$secOrig['id_trayecto'];
                $capMax = (int)($secOrig['capacidad_maxima'] ?? 40);
                $capMin = (int)($secOrig['capacidad_minima'] ?? 10);
                $aula = $secOrig['aula_asignada'] ?? '';
                $horario = $secOrig['horario'] ?? '';
                $adminId = (int)($_SESSION['user']['id'] ?? 2);

                // Verificar si ya existe la sección destino en ese período
                $stmtChk = $db->prepare("SELECT id_seccion FROM secciones WHERE codigo_seccion = ? AND id_carrera = ? AND id_periodo = ? LIMIT 1");
                $stmtChk->bind_param("sii", $codDestino, $idCarrera, $idPeriodoDestino);
                $stmtChk->execute();
                $secDest = $stmtChk->get_result()->fetch_assoc();
                $stmtChk->close();

                if ($secDest) {
                    $idSeccionDestino = (int)$secDest['id_seccion'];
                } else {
                    $stmtIns = $db->prepare("
                        INSERT INTO secciones (codigo_seccion, id_carrera, id_trayecto, id_periodo, capacidad_maxima, capacidad_minima, aula_asignada, horario, estatus, status, created_by)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'activa', 'Aprobada', ?)
                    ");
                    $stmtIns->bind_param("siiiiissi", $codDestino, $idCarrera, $idTrayecto, $idPeriodoDestino, $capMax, $capMin, $aula, $horario, $adminId);
                    $stmtIns->execute();
                    $idSeccionDestino = (int)$stmtIns->insert_id;
                    $stmtIns->close();
                }

                // Copiar estudiantes inscritos
                $copiados = 0;
                if ($idSeccionDestino > 0) {
                    $stmtCopy = $db->prepare("
                        INSERT IGNORE INTO estudiante_seccion (id_estudiante, id_seccion, estatus)
                        SELECT id_estudiante, ?, 'activo'
                        FROM estudiante_seccion
                        WHERE id_seccion = ? AND (estatus = 'activo' OR estatus IS NULL)
                    ");
                    $stmtCopy->bind_param("ii", $idSeccionDestino, $idSeccionOrigen);
                    $stmtCopy->execute();
                    $copiados = (int)$stmtCopy->affected_rows;
                    $stmtCopy->close();

                    if (function_exists('registrarAuditoria')) {
                        registrarAuditoria("INSERT", "secciones", $idSeccionDestino, null, [
                            'origen' => $idSeccionOrigen,
                            'destino' => $idSeccionDestino,
                            'periodo_destino' => $idPeriodoDestino,
                            'estudiantes_copiados' => $copiados
                        ], "Acciones Rápidas", "Copia de sección {$secOrig['codigo_seccion']} -> {$codDestino}");
                    }
                    $mensaje = "Sección <strong>" . htmlspecialchars($codDestino) . "</strong> lista en el período destino. Estudiantes copiados: <strong>{$copiados}</strong>.";
                    $tipoMensaje = 'success';
                }
            }
        }
    } elseif ($accion === 'cambiar_carrera') {
        $idEst = intval($_POST['id_estudiante'] ?? 0);
        $nuevaCarrera = intval($_POST['nueva_carrera'] ?? 0);
        if ($idEst > 0 && $nuevaCarrera > 0) {
            $stmtCur = $db->prepare("
                SELECT u.id, u.idusuario, u.nombre, u.genero, u.fecha_nac, u.turno, u.carrera, c.letra_carrera AS letra_ant
                FROM users u
                LEFT JOIN carreras c ON u.carrera = c.id_carrera
                WHERE u.id = ? LIMIT 1
            ");
            $stmtCur->bind_param("i", $idEst);
            $stmtCur->execute();
            $estRow = $stmtCur->get_result()->fetch_assoc();
            $stmtCur->close();

            $stmtNewC = $db->prepare("SELECT id_carrera, nombre_carrera, letra_carrera FROM carreras WHERE id_carrera = ? LIMIT 1");
            $stmtNewC->bind_param("i", $nuevaCarrera);
            $stmtNewC->execute();
            $newCar = $stmtNewC->get_result()->fetch_assoc();
            $stmtNewC->close();

            if ($estRow && $newCar) {
                $stmtUpd = $db->prepare("UPDATE users SET carrera = ? WHERE id = ?");
                $stmtUpd->bind_param("ii", $nuevaCarrera, $idEst);
                $stmtUpd->execute();
                $stmtUpd->close();

                // Registrar en pnf_cambio_carrera si la tabla existe
                $chkTbl = $db->query("SHOW TABLES LIKE 'pnf_cambio_carrera'");
                if ($chkTbl && $chkTbl->num_rows > 0) {
                    $cedDig = preg_replace('/[^0-9]/', '', $estRow['idusuario']);
                    $sexo = (stripos((string)$estRow['genero'], 'fem') === 0) ? '2' : '1';
                    $fechaHoy = date('Y-m-d');
                    $horaHoy = date('H:i:s');
                    $carAnt = $estRow['letra_ant'] ?? '';
                    $carDest = $newCar['letra_carrera'] ?? '';
                    $operador = $_SESSION['user']['username'] ?? 'admin';
                    $stmtHist = $db->prepare("
                        INSERT INTO pnf_cambio_carrera (cedula, nombre, sexo, fechanac, edad, tipingreso, ingreso, turno, fecha, hora, carrera_anterior, carrera_destino, usuario)
                        VALUES (?, ?, ?, ?, 0, '', '', ?, ?, ?, ?, ?, ?)
                    ");
                    $fNac = (string)($estRow['fecha_nac'] ?? '');
                    $turno = (string)($estRow['turno'] ?? 'Diurno');
                    $stmtHist->bind_param("ssssssssss", $cedDig, $estRow['nombre'], $sexo, $fNac, $turno, $fechaHoy, $horaHoy, $carAnt, $carDest, $operador);
                    @$stmtHist->execute();
                    $stmtHist->close();
                }

                if (function_exists('registrarAuditoria')) {
                    registrarAuditoria("UPDATE", "users", $idEst, ['carrera' => $estRow['carrera']], ['carrera' => $nuevaCarrera], "Acciones Rápidas", "Cambio de carrera a {$newCar['nombre_carrera']}");
                }
                $mensaje = "Carrera actualizada correctamente a <strong>" . htmlspecialchars($newCar['nombre_carrera']) . "</strong>.";
                $tipoMensaje = 'success';
                $cedulaBusqueda = $estRow['idusuario'];
            }
        }
    } elseif ($accion === 'toggle_status') {
        $idEst = intval($_POST['id_estudiante'] ?? 0);
        $nuevoStatus = intval($_POST['nuevo_status'] ?? 1) === 1 ? 1 : 0;
        if ($idEst > 0) {
            $stmtSt = $db->prepare("UPDATE users SET status = ? WHERE id = ? AND estudiante = 1");
            $stmtSt->bind_param("ii", $nuevoStatus, $idEst);
            $stmtSt->execute();
            $stmtSt->close();
            if (function_exists('registrarAuditoria')) {
                registrarAuditoria("UPDATE", "users", $idEst, null, ['status' => $nuevoStatus], "Acciones Rápidas", $nuevoStatus ? "Activación rápida de estudiante" : "Desactivación rápida de estudiante");
            }
            $mensaje = $nuevoStatus ? "Estudiante <strong>ACTIVADO</strong> correctamente." : "Estudiante <strong>DESACTIVADO</strong> correctamente.";
            $tipoMensaje = 'success';
        }
    }
}

if ($cedulaBusqueda !== '') {
    $estudianteEncontrado = $buscarEstPorCedula($cedulaBusqueda);
    if (!$estudianteEncontrado && $mensaje === '') {
        $mensaje = "No se encontró ningún estudiante con la cédula <strong>" . htmlspecialchars($cedulaBusqueda) . "</strong>.";
        $tipoMensaje = 'warning';
    }
}

// Catálogos para los formularios
$secciones = [];
$resSec = $db->query("
    SELECT s.id_seccion, s.codigo_seccion, c.nombre_carrera, p.nombre_periodo,
           (SELECT COUNT(*) FROM estudiante_seccion es WHERE es.id_seccion = s.id_seccion) AS total_est
    FROM secciones s
    LEFT JOIN carreras c ON s.id_carrera = c.id_carrera
    LEFT JOIN periodos_academicos p ON s.id_periodo = p.id_periodo
    ORDER BY p.nombre_periodo DESC, s.codigo_seccion ASC
    LIMIT 300
");
if ($resSec) {
    while ($r = $resSec->fetch_assoc()) $secciones[] = $r;
}

$periodos = [];
$resPer = $db->query("SELECT id_periodo, nombre_periodo, activo FROM periodos_academicos ORDER BY nombre_periodo DESC LIMIT 100");
if ($resPer) {
    while ($r = $resPer->fetch_assoc()) $periodos[] = $r;
}

$carreras = [];
$resCar = $db->query("SELECT id_carrera, nombre_carrera, cod_pensum FROM carreras WHERE id_carrera > 0 AND activa = 1 ORDER BY nombre_carrera ASC");
if ($resCar) {
    while ($r = $resCar->fetch_assoc()) $carreras[] = $r;
}

$titulopag = "Acciones Rápidas - Control de Estudios";
include __DIR__ . '/../' . $perfilActual . '/includes/head.php';
?>

<div class="container-fluid py-4">
    <div class="d-flex justify-content-between align-items-center mb-3">
        <div>
            <h4 class="font-weight-bold text-primary mb-1">
                <i class="fas fa-bolt mr-2"></i>Acciones Rápidas de Control de Estudios
            </h4>
            <p class="text-muted small mb-0">
                Operaciones ágiles: copiar secciones al nuevo período, cambio de carrera, activación de estudiantes y emisión rápida de constancias (Conducta / GTU).
            </p>
        </div>
        <a href="../pnf_certificaciones/" class="btn btn-info btn-sm shadow-sm">
            <i class="fas fa-certificate mr-1"></i> Certificaciones y Grados PNF
        </a>
    </div>

    <?php if ($mensaje !== ''): ?>
        <div class="alert alert-<?= $tipoMensaje ?> alert-dismissible fade show shadow-sm" role="alert">
            <?= $mensaje ?>
            <button type="button" class="close" data-dismiss="alert"><span>&times;</span></button>
        </div>
    <?php endif; ?>

    <div class="row">
        <!-- COLUMNA IZQUIERDA: Búsqueda rápida de estudiante (Cambiar Carrera / Activar / Constancias Conducta & GTU) -->
        <div class="col-lg-7 mb-4">
            <div class="card shadow-sm border-0">
                <div class="card-header bg-primary text-white font-weight-bold">
                    <i class="fas fa-user-cog mr-2"></i>Gestión Rápida de Estudiante (Activar, Cambio de Carrera, Conducta / GTU)
                </div>
                <div class="card-body">
                    <form method="GET" class="form-inline mb-3">
                        <label class="mr-2 font-weight-bold">Cédula:</label>
                        <input type="text" name="cedula" class="form-control mr-2" placeholder="Ej: 28123456 o V-28123456" value="<?= htmlspecialchars($cedulaBusqueda) ?>" required style="min-width:240px;">
                        <button type="submit" class="btn btn-primary"><i class="fas fa-search mr-1"></i>Buscar</button>
                    </form>

                    <?php if ($estudianteEncontrado): ?>
                        <div class="border rounded p-3 bg-light mb-3">
                            <div class="d-flex justify-content-between align-items-start flex-wrap">
                                <div>
                                    <h5 class="mb-1 font-weight-bold"><?= htmlspecialchars($estudianteEncontrado['nombre']) ?></h5>
                                    <div class="small text-muted">
                                        Cédula: <strong><?= htmlspecialchars($estudianteEncontrado['idusuario']) ?></strong> |
                                        Carrera actual: <strong><?= htmlspecialchars($estudianteEncontrado['nombre_carrera'] ?? 'No asignada') ?></strong>
                                    </div>
                                </div>
                                <div>
                                    <?php if ((int)$estudianteEncontrado['status'] === 1): ?>
                                        <span class="badge badge-success px-3 py-2">ACTIVO</span>
                                    <?php else: ?>
                                        <span class="badge badge-danger px-3 py-2">INACTIVO</span>
                                    <?php endif; ?>
                                </div>
                            </div>

                            <hr>

                            <!-- 1. Activar / Desactivar -->
                            <div class="mb-3">
                                <form method="POST" class="d-inline">
                                    <input type="hidden" name="accion" value="toggle_status">
                                    <input type="hidden" name="id_estudiante" value="<?= (int)$estudianteEncontrado['id'] ?>">
                                    <input type="hidden" name="cedula" value="<?= htmlspecialchars($estudianteEncontrado['idusuario']) ?>">
                                    <?php if ((int)$estudianteEncontrado['status'] === 1): ?>
                                        <input type="hidden" name="nuevo_status" value="0">
                                        <button type="submit" class="btn btn-outline-danger btn-sm">
                                            <i class="fas fa-user-slash mr-1"></i>Desactivar Alumno
                                        </button>
                                    <?php else: ?>
                                        <input type="hidden" name="nuevo_status" value="1">
                                        <button type="submit" class="btn btn-success btn-sm">
                                            <i class="fas fa-user-check mr-1"></i>Activar Alumno
                                        </button>
                                    <?php endif; ?>
                                </form>

                                <a target="_blank" href="../constancias/generar_constancia.php?tipo=buena_conducta&estudiante_id=<?= (int)$estudianteEncontrado['id'] ?>" class="btn btn-outline-primary btn-sm ml-1">
                                    <i class="fas fa-award mr-1"></i>Constancia de Conducta
                                </a>
                                <a target="_blank" href="../constancias/generar_constancia.php?tipo=certificacion_gtu&estudiante_id=<?= (int)$estudianteEncontrado['id'] ?>" class="btn btn-outline-info btn-sm ml-1">
                                    <i class="fas fa-stamp mr-1"></i>Certificación GTU
                                </a>
                                <a target="_blank" href="../constancias/generar_constancia.php?tipo=estudios&estudiante_id=<?= (int)$estudianteEncontrado['id'] ?>" class="btn btn-outline-secondary btn-sm ml-1">
                                    <i class="fas fa-file-pdf mr-1"></i>Constancia de Estudios
                                </a>
                            </div>

                            <!-- 2. Cambio de Carrera -->
                            <form method="POST" class="form-row align-items-end">
                                <input type="hidden" name="accion" value="cambiar_carrera">
                                <input type="hidden" name="id_estudiante" value="<?= (int)$estudianteEncontrado['id'] ?>">
                                <input type="hidden" name="cedula" value="<?= htmlspecialchars($estudianteEncontrado['idusuario']) ?>">
                                <div class="col-md-8">
                                    <label class="small font-weight-bold mb-1">Cambiar a nueva carrera:</label>
                                    <select name="nueva_carrera" class="form-control form-control-sm" required>
                                        <option value="">-- Seleccionar Carrera --</option>
                                        <?php foreach ($carreras as $c): ?>
                                            <option value="<?= (int)$c['id_carrera'] ?>" <?= ((int)$c['id_carrera'] === (int)$estudianteEncontrado['carrera']) ? 'selected' : '' ?>>
                                                <?= htmlspecialchars($c['nombre_carrera']) ?> <?= $c['cod_pensum'] ? '(' . htmlspecialchars($c['cod_pensum']) . ')' : '' ?>
                                            </option>
                                        <?php endforeach; ?>
                                    </select>
                                </div>
                                <div class="col-md-4">
                                    <button type="submit" class="btn btn-warning btn-sm btn-block font-weight-bold">
                                        <i class="fas fa-exchange-alt mr-1"></i>Cambiar Carrera
                                    </button>
                                </div>
                            </form>
                        </div>
                    <?php endif; ?>
                </div>
            </div>
        </div>

        <!-- COLUMNA DERECHA: Copiar Sección a otro Período -->
        <div class="col-lg-5 mb-4">
            <div class="card shadow-sm border-0">
                <div class="card-header bg-dark text-white font-weight-bold">
                    <i class="fas fa-copy mr-2"></i>Copiar Sección a Nuevo Período
                </div>
                <div class="card-body">
                    <form method="POST">
                        <input type="hidden" name="accion" value="copiar_seccion">
                        <div class="form-group">
                            <label class="small font-weight-bold">Sección de Origen:</label>
                            <select name="id_seccion_origen" class="form-control form-control-sm" required>
                                <option value="">-- Seleccione una sección --</option>
                                <?php foreach ($secciones as $s): ?>
                                    <option value="<?= (int)$s['id_seccion'] ?>">
                                        [<?= htmlspecialchars($s['nombre_periodo'] ?? 'S/P') ?>] <?= htmlspecialchars($s['codigo_seccion']) ?> — <?= htmlspecialchars($s['nombre_carrera'] ?? '') ?> (<?= (int)$s['total_est'] ?> est.)
                                    </option>
                                <?php endforeach; ?>
                            </select>
                        </div>

                        <div class="form-group">
                            <label class="small font-weight-bold">Período Académico Destino:</label>
                            <select name="id_periodo_destino" class="form-control form-control-sm" required>
                                <option value="">-- Seleccione período destino --</option>
                                <?php foreach ($periodos as $p): ?>
                                    <option value="<?= (int)$p['id_periodo'] ?>">
                                        <?= htmlspecialchars($p['nombre_periodo']) ?> <?= ((int)$p['activo'] === 1) ? '(ACTIVO)' : '' ?>
                                    </option>
                                <?php endforeach; ?>
                            </select>
                        </div>

                        <div class="form-group">
                            <label class="small font-weight-bold">Nuevo Código de Sección (opcional):</label>
                            <input type="text" name="nuevo_codigo" class="form-control form-control-sm" placeholder="Dejar vacío para mantener el mismo código">
                        </div>

                        <button type="submit" class="btn btn-dark btn-sm btn-block font-weight-bold">
                            <i class="fas fa-clone mr-1"></i>Copiar Sección y Estudiantes
                        </button>
                    </form>
                </div>
            </div>
        </div>
    </div>
</div>

<?php include __DIR__ . '/../' . $perfilActual . '/includes/footer.php'; ?>
