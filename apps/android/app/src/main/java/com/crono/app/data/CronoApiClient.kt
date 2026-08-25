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
import kotlinx.serialization.json.Json

const val CRONO_BASE_URL = "http://10.0.2.2:3000"

sealed interface ApiResult<out T> {
    data class Exito<T>(val datos: T) : ApiResult<T>
    data class Fallo(val mensaje: String) : ApiResult<Nothing>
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
            ApiResult.Fallo(mensaje)
        }
    }

    suspend fun obtenerMe(token: String): ApiResult<MeResponse> {
        val respuesta = client.get("$baseUrl/api/me") {
            header("Authorization", "Bearer $token")
        }
        return leerRespuesta(respuesta)
    }

    suspend fun listarFichajes(token: String, orgId: String, mes: Int, anio: Int): ApiResult<TimeEntriesResponse> {
        val respuesta = client.get("$baseUrl/api/time-entries") {
            header("Authorization", "Bearer $token")
            url {
                parameters.append("orgId", orgId)
                parameters.append("mes", mes.toString())
                parameters.append("anio", anio.toString())
            }
        }
        return leerRespuesta(respuesta)
    }

    suspend fun marcar(token: String, orgId: String, tipo: String): ApiResult<Fichaje> {
        val respuesta = client.post("$baseUrl/api/time-entries/marcar") {
            header("Authorization", "Bearer $token")
            contentType(ContentType.Application.Json)
            setBody(MarcarRequest(orgId, tipo))
        }
        return leerRespuesta(respuesta)
    }
}
