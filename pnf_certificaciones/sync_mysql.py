"""
Sync live MariaDB/MySQL 'pnfdiurno' database (phpMyAdmin) into local indexed SQLite (data/pnf.db),
preserving local 'solicitudes_grado' and 'paralelos_ptf' tables.
"""

import os
import sqlite3
import subprocess
import time

import etl

MYSQL_HOST = os.environ.get("MYSQL_HOST", "127.0.0.1")
MYSQL_USER = os.environ.get("MYSQL_USER", "root")
MYSQL_PASS = os.environ.get("MYSQL_PASS", "123456")
MYSQL_DB = os.environ.get("MYSQL_DB", "pnfdiurno")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DUMP_TEMP = os.path.join(BASE_DIR, "data", "pnfdiurno_live.sql")


def sync_from_mysql() -> dict:
    t0 = time.time()
    os.makedirs(os.path.dirname(etl.DB_PATH), exist_ok=True)

    # 1. Backup local user-managed tables if DB exists
    saved_grado = []
    saved_paralelos = []
    saved_malla1 = []
    saved_coef = []
    if os.path.exists(etl.DB_PATH):
        conn = sqlite3.connect(etl.DB_PATH)
        try:
            saved_grado = conn.execute(
                "SELECT cedula, pensum, nivel, lapso_grado, marcado_en, COALESCE(modalidad, 'Acto de Grado') FROM solicitudes_grado"
            ).fetchall()
        except sqlite3.OperationalError:
            pass
        try:
            saved_paralelos = conn.execute(
                "SELECT cedula, pensum, cod_mat, marcado_en FROM paralelos_ptf"
            ).fetchall()
        except sqlite3.OperationalError:
            pass
        try:
            saved_malla1 = conn.execute(
                "SELECT cedula, slot, nombre_uc, nota, lapso, seccion, updated_at FROM malla1_txc_notas"
            ).fetchall()
        except sqlite3.OperationalError:
            pass
        try:
            saved_coef = conn.execute(
                "SELECT cedula, pensum, nivel, nombre, nucleo, max_lapso, uc_total, ira_certificado, ira_historico, payload_json FROM coef_students"
            ).fetchall()
        except sqlite3.OperationalError:
            pass
        conn.close()

    # 2. Dump live MySQL tables (excluding *_auditoria and empty notas_*)
    tables = [
        "pensum", "directivos", "seccion", "lapso", "tipos_lapso",
        "electivas", "lismat", "lismat_mod_cxc", "alumno", "notas", "cambio_carrera",
    ]
    cmd = [
        "mariadb-dump",
        f"-h{MYSQL_HOST}",
        f"-u{MYSQL_USER}",
        f"-p{MYSQL_PASS}",
        "--skip-extended-insert",
        "--complete-insert=FALSE",
        MYSQL_DB,
        *tables,
    ]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    with open(DUMP_TEMP, "w", encoding="utf-8") as out_f:
        for line in proc.stdout:
            if line.startswith("INSERT INTO ") and " VALUES (" in line:
                idx = line.index(" VALUES (")
                out_f.write(line[:idx + 7] + "\n")
                out_f.write(line[idx + 8:])
            else:
                out_f.write(line)
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(proc.stderr.read())

    # 3. Run streaming ETL against the fresh dump
    old_dump = etl.SQL_DUMP_PATH
    etl.SQL_DUMP_PATH = DUMP_TEMP
    try:
        etl.run_etl()
    finally:
        etl.SQL_DUMP_PATH = old_dump
        if os.path.exists(DUMP_TEMP):
            os.remove(DUMP_TEMP)

    # 4. Restore local user-managed tables
    conn = sqlite3.connect(etl.DB_PATH)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS solicitudes_grado (
            cedula TEXT NOT NULL,
            pensum TEXT NOT NULL,
            nivel TEXT NOT NULL,
            lapso_grado TEXT NOT NULL,
            marcado_en TEXT NOT NULL,
            modalidad TEXT NOT NULL DEFAULT 'Acto de Grado',
            PRIMARY KEY (cedula, pensum, nivel, lapso_grado)
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS paralelos_ptf (
            cedula TEXT NOT NULL,
            pensum TEXT NOT NULL,
            cod_mat TEXT NOT NULL,
            marcado_en TEXT NOT NULL,
            PRIMARY KEY (cedula, pensum, cod_mat)
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS malla1_txc_notas (
            cedula TEXT NOT NULL,
            slot TEXT NOT NULL,
            nombre_uc TEXT NOT NULL,
            nota TEXT NOT NULL,
            lapso TEXT NOT NULL,
            seccion TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (cedula, slot)
        )
        """
    )
    if saved_grado:
        conn.executemany(
            "INSERT OR REPLACE INTO solicitudes_grado VALUES (?,?,?,?,?,?)", saved_grado
        )
    if saved_paralelos:
        conn.executemany(
            "INSERT OR REPLACE INTO paralelos_ptf VALUES (?,?,?,?)", saved_paralelos
        )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS coef_students (
            cedula TEXT NOT NULL,
            pensum TEXT NOT NULL,
            nivel TEXT NOT NULL,
            nombre TEXT NOT NULL,
            nucleo TEXT NOT NULL DEFAULT 'Núcleo COEF',
            max_lapso TEXT NOT NULL,
            uc_total INTEGER NOT NULL,
            ira_certificado REAL NOT NULL,
            ira_historico REAL NOT NULL,
            payload_json TEXT NOT NULL,
            PRIMARY KEY (cedula, pensum, nivel)
        )
        """
    )
    if saved_malla1:
        conn.executemany(
            "INSERT OR REPLACE INTO malla1_txc_notas VALUES (?,?,?,?,?,?,?)", saved_malla1
        )
    if saved_coef:
        conn.executemany(
            "INSERT OR REPLACE INTO coef_students VALUES (?,?,?,?,?,?,?,?,?,?)", saved_coef
        )
    conn.commit()
    notas_cnt = conn.execute("SELECT COUNT(*) FROM notas").fetchone()[0]
    alu_cnt = conn.execute("SELECT COUNT(*) FROM alumno").fetchone()[0]
    conn.close()

    return {
        "ok": True,
        "elapsed_s": round(time.time() - t0, 2),
        "alumno": alu_cnt,
        "notas": notas_cnt,
        "restored_grado": len(saved_grado),
        "restored_paralelos": len(saved_paralelos),
    }


if __name__ == "__main__":
    print(sync_from_mysql())
