package com.crono.app.data

import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.Parameters
import io.ktor.http.headersOf
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class CronoApiClientTest {

    private fun clienteConRespuesta(status: HttpStatusCode, cuerpo: String): CronoApiClient {
        val engine = MockEngine { _: HttpRequestData ->
            respond(
                content = cuerpo,
                status = status,
                headers = headersOf(HttpHeaders.ContentType, "application/json")
            )
        }
        val httpClient = HttpClient(engine) {
            install(ContentNegotiation) { json(Json { ignoreUnknownKeys = true }) }
        }
        return CronoApiClient(client = httpClient)
    }

    @Test
    fun `obtenerMe exitoso parsea las membresias`() = runTest {
        val cliente = clienteConRespuesta(
            HttpStatusCode.OK,
            """{"userId":"u1","email":"a@b.com","memberships":[{"org_id":"o1","rol":"empleado","organizations":{"nombre":"Acme"}}]}"""
        )
        val resultado = cliente.obtenerMe("token-falso")
        assertTrue(resultado is ApiResult.Exito)
        val datos = (resultado as ApiResult.Exito).datos
        assertEquals("u1", datos.userId)
        assertEquals("empleado", datos.memberships[0].rol)
        assertEquals("Acme", datos.memberships[0].organizations?.nombre)
    }

    @Test
    fun `obtenerMe con 401 devuelve el mensaje de error del servidor y expone el estado`() = runTest {
        val cliente = clienteConRespuesta(HttpStatusCode.Unauthorized, """{"error":"No autenticado"}""")
        val resultado = cliente.obtenerMe("token-invalido")
        assertTrue(resultado is ApiResult.Fallo)
        val fallo = resultado as ApiResult.Fallo
        assertEquals("No autenticado", fallo.mensaje)
        assertEquals(401, fallo.estado)
    }

    @Test
    fun `marcar exitoso devuelve el fichaje actualizado`() = runTest {
        val cliente = clienteConRespuesta(
            HttpStatusCode.OK,
            // Shape real de PostgREST: timestamptz con offset explícito, no "Z"
            // (ver supabase/migrations/20260821090006_time_entries.sql).
            """{"id":"f1","fecha":"2026-08-25","ingreso":"2026-08-25T13:00:00.123456+00:00","salida_almuerzo":null,"regreso_almuerzo":null,"salida":null}"""
        )
        val resultado = cliente.marcar("token-falso", "org1", "ingreso")
        assertTrue(resultado is ApiResult.Exito)
        assertEquals("2026-08-25T13:00:00.123456+00:00", (resultado as ApiResult.Exito).datos.ingreso)
    }

    @Test
    fun `marcar con 400 devuelve el mensaje de validacion del servidor`() = runTest {
        val cliente = clienteConRespuesta(HttpStatusCode.BadRequest, """{"error":"Ya marcaste tu ingreso hoy"}""")
        val resultado = cliente.marcar("token-falso", "org1", "ingreso")
        assertTrue(resultado is ApiResult.Fallo)
        val fallo = resultado as ApiResult.Fallo
        assertEquals("Ya marcaste tu ingreso hoy", fallo.mensaje)
        assertEquals(400, fallo.estado)
    }

    @Test
    fun `listarFichajes exitoso envia orgId, mes y anio como query params y tolera columnas desconocidas`() = runTest {
        var parametrosCapturados: Parameters? = null
        val engine = MockEngine { request: HttpRequestData ->
            parametrosCapturados = request.url.parameters
            respond(
                // Payload realista: incluye columnas reales de la tabla time_entries
                // (org_id, employee_id, origen, estado) que Fichaje no declara,
                // para probar que ignoreUnknownKeys realmente las tolera. Timestamp
                // con offset explícito, el shape real de PostgREST — no "Z".
                content = """{"entries":[{"id":"f1","fecha":"2026-08-25","ingreso":"2026-08-25T13:00:00.123456+00:00","salida_almuerzo":null,"regreso_almuerzo":null,"salida":null,"org_id":"org1","employee_id":"e1","origen":"web","estado":"borrador"}]}""",
                status = HttpStatusCode.OK,
                headers = headersOf(HttpHeaders.ContentType, "application/json")
            )
        }
        val httpClient = HttpClient(engine) {
            install(ContentNegotiation) { json(Json { ignoreUnknownKeys = true }) }
        }
        val cliente = CronoApiClient(client = httpClient)

        val resultado = cliente.listarFichajes("token-falso", "org1", 8, 2026)

        assertTrue(resultado is ApiResult.Exito)
        val datos = (resultado as ApiResult.Exito).datos
        assertEquals(1, datos.entries.size)
        assertEquals("f1", datos.entries[0].id)
        assertEquals("2026-08-25T13:00:00.123456+00:00", datos.entries[0].ingreso)

        assertEquals("org1", parametrosCapturados?.get("orgId"))
        assertEquals("8", parametrosCapturados?.get("mes"))
        assertEquals("2026", parametrosCapturados?.get("anio"))
    }

    // --- Regresión de Critical #2: una falla de E/S (sin señal, DNS, timeout) no
    // debe escapar como excepción — debe convertirse en ApiResult.Fallo. Sin esto,
    // la excepción sale del viewModelScope.launch del caller sin un
    // CoroutineExceptionHandler y mata el proceso.

    private fun clienteQueLanzaFalloDeRed(): CronoApiClient {
        val engine = MockEngine { _: HttpRequestData ->
            throw IOException("Simulando falla de red (sin señal / DNS / timeout)")
        }
        val httpClient = HttpClient(engine) {
            install(ContentNegotiation) { json(Json { ignoreUnknownKeys = true }) }
        }
        return CronoApiClient(client = httpClient)
    }

    @Test
    fun `obtenerMe con falla de red devuelve Fallo en vez de lanzar`() = runTest {
        val cliente = clienteQueLanzaFalloDeRed()
        val resultado = cliente.obtenerMe("token")
        assertTrue(resultado is ApiResult.Fallo)
        val fallo = resultado as ApiResult.Fallo
        assertEquals("No se pudo conectar. Revisa tu conexión e intenta de nuevo.", fallo.mensaje)
        assertNull(fallo.estado)
    }

    @Test
    fun `listarFichajes con falla de red devuelve Fallo en vez de lanzar`() = runTest {
        val cliente = clienteQueLanzaFalloDeRed()
        val resultado = cliente.listarFichajes("token", "org1", 8, 2026)
        assertTrue(resultado is ApiResult.Fallo)
        assertEquals(
            "No se pudo conectar. Revisa tu conexión e intenta de nuevo.",
            (resultado as ApiResult.Fallo).mensaje
        )
    }

    @Test
    fun `marcar con falla de red devuelve Fallo en vez de lanzar`() = runTest {
        val cliente = clienteQueLanzaFalloDeRed()
        val resultado = cliente.marcar("token", "org1", "ingreso")
        assertTrue(resultado is ApiResult.Fallo)
        assertEquals(
            "No se pudo conectar. Revisa tu conexión e intenta de nuevo.",
            (resultado as ApiResult.Fallo).mensaje
        )
    }

    @Test
    fun `cuerpo de error no JSON con estado 500 usa el mensaje de fallback y expone el estado`() = runTest {
        val engine = MockEngine { _: HttpRequestData ->
            respond(
                content = "<html><body>Internal Server Error</body></html>",
                status = HttpStatusCode.InternalServerError,
                headers = headersOf(HttpHeaders.ContentType, "text/html")
            )
        }
        val httpClient = HttpClient(engine) {
            install(ContentNegotiation) { json(Json { ignoreUnknownKeys = true }) }
        }
        val cliente = CronoApiClient(client = httpClient)

        val resultado = cliente.obtenerMe("token")
        assertTrue(resultado is ApiResult.Fallo)
        val fallo = resultado as ApiResult.Fallo
        assertEquals("Error de servidor (500)", fallo.mensaje)
        assertEquals(500, fallo.estado)
    }
}
