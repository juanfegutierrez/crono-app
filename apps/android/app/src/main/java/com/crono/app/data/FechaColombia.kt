package com.crono.app.data

import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException

// Colombia es UTC-5 todo el año, sin horario de verano. El patrón correcto
// es desplazar el instante UTC por el offset y leer los campos del
// instante YA desplazado — nunca recortar un string asumiendo que ya está
// en hora local (ese error ya costó un bug real de 5 horas en la web, ver
// apps/web/lib/colombia-fecha.ts).
private val OFFSET_COLOMBIA = ZoneOffset.ofHours(-5)
private val FORMATO_FECHA = DateTimeFormatter.ISO_LOCAL_DATE
private val FORMATO_HORA = DateTimeFormatter.ofPattern("HH:mm")

fun fechaHoyColombia(instante: Instant = Instant.now()): String {
    return instante.atOffset(OFFSET_COLOMBIA).toLocalDate().format(FORMATO_FECHA)
}

fun mesYAnioColombia(instante: Instant = Instant.now()): Pair<Int, Int> {
    val fecha = instante.atOffset(OFFSET_COLOMBIA).toLocalDate()
    return fecha.monthValue to fecha.year
}

fun horaColombia(isoInstant: String?): String {
    if (isoInstant == null) return "--:--"
    // OJO: Instant.parse() usa DateTimeFormatter.ISO_INSTANT, que en OpenJDK 8/11
    // (la base de java.time en Android API 26-33) exige una "Z" literal y
    // *lanza* DateTimeParseException ante un offset explícito como "+00:00"
    // (soporte agregado recién en JDK 12). PostgREST devuelve timestamptz con
    // offset explícito, no con "Z" — por eso este parseo usa OffsetDateTime.parse()
    // con ISO_OFFSET_DATE_TIME, que acepta AMBAS formas en cualquier nivel de API.
    return try {
        OffsetDateTime.parse(isoInstant).toInstant().atOffset(OFFSET_COLOMBIA).format(FORMATO_HORA)
    } catch (e: DateTimeParseException) {
        "--:--"
    }
}
