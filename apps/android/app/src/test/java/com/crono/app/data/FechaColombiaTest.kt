package com.crono.app.data

import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Test

class FechaColombiaTest {
    @Test
    fun `fechaHoyColombia se queda en el dia anterior justo antes de la medianoche colombiana`() {
        // 2026-08-25T04:59:00Z son las 2026-08-24 23:59 en Colombia (UTC-5).
        assertEquals("2026-08-24", fechaHoyColombia(Instant.parse("2026-08-25T04:59:00Z")))
    }

    @Test
    fun `fechaHoyColombia cruza al dia siguiente justo despues de la medianoche colombiana`() {
        // 2026-08-25T05:01:00Z son las 2026-08-25 00:01 en Colombia (UTC-5).
        assertEquals("2026-08-25", fechaHoyColombia(Instant.parse("2026-08-25T05:01:00Z")))
    }

    @Test
    fun `mesYAnioColombia cruza de mes y de anio junto con el dia`() {
        // 2027-01-01T04:59:00Z son las 2026-12-31 23:59 en Colombia (UTC-5): sigue siendo
        // diciembre de 2026, no enero de 2027 — el caso exacto que una implementacion ingenua
        // (recortar el string UTC) resuelve mal.
        assertEquals(12 to 2026, mesYAnioColombia(Instant.parse("2027-01-01T04:59:00Z")))
    }

    @Test
    fun `horaColombia formatea el shape real que devuelve PostgREST con offset explicito`() {
        // PostgREST serializa timestamptz con offset explícito, no con "Z"
        // (ver supabase/migrations/20260821090006_time_entries.sql +
        // NextResponse.json en apps/web). 2026-08-25T13:00:00.123456+00:00
        // son las 08:00 en Colombia (UTC-5). Instant.parse() (ISO_INSTANT)
        // lanza DateTimeParseException con este shape en OpenJDK 8/11 —
        // exactamente la base de java.time en Android API 26-33 — porque el
        // soporte de offset explícito en ISO_INSTANT llegó recién en JDK 12.
        assertEquals("08:00", horaColombia("2026-08-25T13:00:00.123456+00:00"))
    }

    @Test
    fun `horaColombia tambien acepta el shape con Z literal`() {
        // 2026-08-25T13:00:00.000Z son las 08:00 en Colombia (UTC-5). Ningún
        // caller real de esta app produce este shape (ver test anterior),
        // pero OffsetDateTime.parse() lo acepta igual — se prueba para que
        // quede claro que ambos shapes funcionan, no solo el que faltaba.
        assertEquals("08:00", horaColombia("2026-08-25T13:00:00.000Z"))
    }

    @Test
    fun `horaColombia devuelve guiones cuando el instante es null`() {
        assertEquals("--:--", horaColombia(null))
    }

    @Test
    fun `horaColombia devuelve guiones en vez de lanzar cuando el string es invalido`() {
        assertEquals("--:--", horaColombia("no-es-una-fecha"))
    }
}
