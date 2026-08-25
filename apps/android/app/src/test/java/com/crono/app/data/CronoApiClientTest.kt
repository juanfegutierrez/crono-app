package com.crono.app.data

import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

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
    fun `obtenerMe con 401 devuelve el mensaje de error del servidor`() = runTest {
        val cliente = clienteConRespuesta(HttpStatusCode.Unauthorized, """{"error":"No autenticado"}""")
        val resultado = cliente.obtenerMe("token-invalido")
        assertTrue(resultado is ApiResult.Fallo)
        assertEquals("No autenticado", (resultado as ApiResult.Fallo).mensaje)
    }

    @Test
    fun `marcar exitoso devuelve el fichaje actualizado`() = runTest {
        val cliente = clienteConRespuesta(
            HttpStatusCode.OK,
            """{"id":"f1","fecha":"2026-08-25","ingreso":"2026-08-25T13:00:00.000Z","salida_almuerzo":null,"regreso_almuerzo":null,"salida":null}"""
        )
        val resultado = cliente.marcar("token-falso", "org1", "ingreso")
        assertTrue(resultado is ApiResult.Exito)
        assertEquals("2026-08-25T13:00:00.000Z", (resultado as ApiResult.Exito).datos.ingreso)
    }

    @Test
    fun `marcar con 400 devuelve el mensaje de validacion del servidor`() = runTest {
        val cliente = clienteConRespuesta(HttpStatusCode.BadRequest, """{"error":"Ya marcaste tu ingreso hoy"}""")
        val resultado = cliente.marcar("token-falso", "org1", "ingreso")
        assertTrue(resultado is ApiResult.Fallo)
        assertEquals("Ya marcaste tu ingreso hoy", (resultado as ApiResult.Fallo).mensaje)
    }
}
