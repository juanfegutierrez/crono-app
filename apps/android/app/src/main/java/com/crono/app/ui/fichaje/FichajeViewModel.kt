package com.crono.app.ui.fichaje

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.crono.app.data.ApiResult
import com.crono.app.data.CronoApiClient
import com.crono.app.data.Fichaje
import com.crono.app.data.SesionStore
import com.crono.app.data.fechaHoyColombia
import com.crono.app.data.mesYAnioColombia
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.time.Instant

sealed interface EstadoFichaje {
    data object Cargando : EstadoFichaje
    data class NoAutorizado(val mensaje: String) : EstadoFichaje
    data class SoloWeb(val rol: String) : EstadoFichaje
    data class ErrorCarga(val mensaje: String) : EstadoFichaje
    data class Listo(
        val organizacion: String,
        val fichajeHoy: Fichaje?,
        val marcando: Boolean = false,
        val error: String? = null
    ) : EstadoFichaje
}

class FichajeViewModel(application: Application) : AndroidViewModel(application) {
    private val sesionStore = SesionStore(application)
    private val api = CronoApiClient()
    private val _estado = MutableStateFlow<EstadoFichaje>(EstadoFichaje.Cargando)
    val estado: StateFlow<EstadoFichaje> = _estado

    private var token: String? = null
    private var orgId: String? = null

    fun cargar() {
        viewModelScope.launch {
            val tokenActual = sesionStore.tokenActual.first()
            if (tokenActual == null) {
                _estado.value = EstadoFichaje.NoAutorizado("No hay sesión activa")
                return@launch
            }
            token = tokenActual

            when (val me = api.obtenerMe(tokenActual)) {
                is ApiResult.Fallo -> {
                    // Solo un 401 significa "el token ya no sirve" — un 400 transitorio
                    // (p. ej. si la consulta de memberships en /api/me falla) no debe
                    // forzar un re-login completo, porque no hay refresh token y eso
                    // alimenta el rate limit de Supabase Auth.
                    if (me.estado == 401) {
                        sesionStore.borrarToken()
                    }
                    _estado.value = EstadoFichaje.NoAutorizado(me.mensaje)
                }
                is ApiResult.Exito -> {
                    val memberships = me.datos.memberships
                    if (memberships.isEmpty()) {
                        _estado.value = EstadoFichaje.NoAutorizado("Tu cuenta no pertenece a ninguna organización")
                        return@launch
                    }
                    // Misma regla que ya usa apps/web/app/bienvenida/page.tsx: si CUALQUIER
                    // membresía es owner/admin, se remite a la web — nunca se decide solo con
                    // la primera membresía (un empleado con otra membresía de gestor en otra
                    // organización no debe quedar bloqueado erróneamente, ni al revés quedar
                    // habilitado en Android cuando en la web lo mandan a /dashboard).
                    val gestor = memberships.firstOrNull { it.rol == "owner" || it.rol == "admin" }
                    if (gestor != null) {
                        _estado.value = EstadoFichaje.SoloWeb(gestor.rol)
                        return@launch
                    }
                    val membresia = memberships.first()
                    orgId = membresia.org_id
                    cargarFichajeDeHoy(membresia.organizations?.nombre ?: "tu organización")
                }
            }
        }
    }

    private suspend fun cargarFichajeDeHoy(nombreOrganizacion: String) {
        val tokenActual = token ?: return
        val orgActual = orgId ?: return
        // Un solo Instant.now() para ambos cálculos: si se tomaran por separado,
        // un cruce de medianoche entre las dos líneas podría hacer que el mes/año
        // y el "hoy" queden en días distintos.
        val ahora = Instant.now()
        val (mes, anio) = mesYAnioColombia(ahora)
        val hoy = fechaHoyColombia(ahora)

        when (val entries = api.listarFichajes(tokenActual, orgActual, mes, anio)) {
            is ApiResult.Fallo -> {
                // No emitir un Listo(fichajeHoy = null) falso: la pantalla lo leería
                // como "todavía no marcó ingreso" y habilitaría el botón para un
                // empleado que ya fichó, aunque el servidor rechace el duplicado.
                _estado.value = EstadoFichaje.ErrorCarga(entries.mensaje)
            }
            is ApiResult.Exito -> {
                val fichajeHoy = entries.datos.entries.find { it.fecha == hoy }
                _estado.value = EstadoFichaje.Listo(nombreOrganizacion, fichajeHoy)
            }
        }
    }

    fun marcar(tipo: String) {
        val actual = _estado.value
        if (actual !is EstadoFichaje.Listo || actual.marcando) return
        val tokenActual = token ?: return
        val orgActual = orgId ?: return

        _estado.value = actual.copy(marcando = true, error = null)
        viewModelScope.launch {
            when (val resultado = api.marcar(tokenActual, orgActual, tipo)) {
                is ApiResult.Fallo -> {
                    val estadoActual = _estado.value
                    if (estadoActual is EstadoFichaje.Listo) {
                        // Un 401 en /marcar es el camino documentado de expiración de
                        // token: hay que sacar al empleado a NoAutorizado (que ya ofrece
                        // "Volver a ingresar"), no dejarlo varado con un error inline sin
                        // salida.
                        _estado.value = if (resultado.estado == 401) {
                            EstadoFichaje.NoAutorizado(resultado.mensaje)
                        } else {
                            estadoActual.copy(marcando = false, error = resultado.mensaje)
                        }
                    }
                }
                is ApiResult.Exito -> {
                    val estadoActual = _estado.value
                    if (estadoActual is EstadoFichaje.Listo) {
                        _estado.value = estadoActual.copy(marcando = false, fichajeHoy = resultado.datos, error = null)
                    }
                }
            }
        }
    }

    fun cerrarSesion(alCerrarSesion: () -> Unit) {
        viewModelScope.launch {
            sesionStore.borrarToken()
            alCerrarSesion()
        }
    }
}
