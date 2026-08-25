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

sealed interface EstadoFichaje {
    data object Cargando : EstadoFichaje
    data class NoAutorizado(val mensaje: String) : EstadoFichaje
    data class SoloWeb(val rol: String) : EstadoFichaje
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
                    sesionStore.borrarToken()
                    _estado.value = EstadoFichaje.NoAutorizado(me.mensaje)
                }
                is ApiResult.Exito -> {
                    val membresia = me.datos.memberships.firstOrNull()
                    if (membresia == null) {
                        _estado.value = EstadoFichaje.NoAutorizado("Tu cuenta no pertenece a ninguna organización")
                        return@launch
                    }
                    if (membresia.rol != "empleado") {
                        _estado.value = EstadoFichaje.SoloWeb(membresia.rol)
                        return@launch
                    }
                    orgId = membresia.org_id
                    cargarFichajeDeHoy(membresia.organizations?.nombre ?: "tu organización")
                }
            }
        }
    }

    private suspend fun cargarFichajeDeHoy(nombreOrganizacion: String) {
        val tokenActual = token ?: return
        val orgActual = orgId ?: return
        val (mes, anio) = mesYAnioColombia()
        val hoy = fechaHoyColombia()

        when (val entries = api.listarFichajes(tokenActual, orgActual, mes, anio)) {
            is ApiResult.Fallo -> {
                _estado.value = EstadoFichaje.Listo(nombreOrganizacion, fichajeHoy = null, error = entries.mensaje)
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
                        _estado.value = estadoActual.copy(marcando = false, error = resultado.mensaje)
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
