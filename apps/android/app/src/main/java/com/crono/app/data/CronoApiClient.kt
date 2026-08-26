package com.crono.app.data

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.request.url
import io.ktor.client.statement.HttpResponse
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.http.isSuccess
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import java.io.IOException

const val CRONO_BASE_URL = "http://10.0.2.2:3000"

sealed interface ApiResult<out T> {
    data class Exito<T>(val datos: T) : ApiResult<T>
    data class Fallo(val mensaje: String, val estado: Int? = null) : ApiResult<Nothing>
}

class CronoApiClient(
    private val baseUrl: String = CRONO_BASE_URL,
    private val client: HttpClient = HttpClient(OkHttp) {
        install(ContentNegotiation) { json(Json { ignoreUnknownKeys = true }) }
    }
) {
    private suspend inline fun <reified T> leerRespuesta(respuesta: HttpResponse): ApiResult<T> {
        return if (respuesta.status.isSuccess()) {
            ApiResult.Exito(respuesta.body())
        } else {
            val mensaje = try {
                respuesta.body<ErrorResponse>().error
            } catch (e: Exception) {
                "Error de servidor (${respuesta.status.value})"
            }
            ApiResult.Fallo(mensaje, respuesta.status.value)
        }
    }

    // Envuelve la llamada HTTP: el motor de OkHttp lanza excepciones de E/S
    // (ConnectException, UnknownHostException, timeouts) directamente fuera de
    // client.get/post cuando no hay señal o el servidor no responde — eso no es
    // un fallo HTTP con status, así que leerRespuesta() nunca lo ve. Sin este
    // try/catch la excepción escapa del viewModelScope.launch del caller y mata
    // el proceso (no hay CoroutineExceptionHandler instalado). CancellationException
    // se relanza siempre: cancelar una corrutina no es un error de red.
    private suspend inline fun <reified T> peticion(bloque: suspend () -> HttpResponse): ApiResult<T> {
        val respuesta = try {
            bloque()
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            return ApiResult.Fallo("No se pudo conectar. Revisa tu conexión e intenta de nuevo.")
        }
        return leerRespuesta(respuesta)
    }

    suspend fun obtenerMe(token: String): ApiResult<MeResponse> = peticion {
        client.get("$baseUrl/api/me") {
            header("Authorization", "Bearer $token")
        }
    }

    suspend fun listarFichajes(token: String, orgId: String, mes: Int, anio: Int): ApiResult<TimeEntriesResponse> = peticion {
        client.get("$baseUrl/api/time-entries") {
            header("Authorization", "Bearer $token")
            url {
                parameters.append("orgId", orgId)
                parameters.append("mes", mes.toString())
                parameters.append("anio", anio.toString())
            }
        }
    }

    suspend fun marcar(token: String, orgId: String, tipo: String): ApiResult<Fichaje> = peticion {
        client.post("$baseUrl/api/time-entries/marcar") {
            header("Authorization", "Bearer $token")
            contentType(ContentType.Application.Json)
            setBody(MarcarRequest(orgId, tipo))
        }
    }
}
