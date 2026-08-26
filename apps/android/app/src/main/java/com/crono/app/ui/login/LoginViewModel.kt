package com.crono.app.ui.login

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.crono.app.data.SesionStore
import com.crono.app.data.SupabaseClientProvider
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.exception.AuthErrorCode
import io.github.jan.supabase.auth.exception.AuthRestException
import io.github.jan.supabase.auth.providers.builtin.Email
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

sealed interface EstadoLogin {
    data object Inicial : EstadoLogin
    data object Cargando : EstadoLogin
    data class Error(val mensaje: String) : EstadoLogin
    data object Exitoso : EstadoLogin
}

fun validarCampos(email: String, password: String): String? {
    if (email.isBlank() || password.isBlank()) return "Ingresa tu correo y tu contraseña"
    return null
}

class LoginViewModel(application: Application) : AndroidViewModel(application) {
    private val sesionStore = SesionStore(application)
    private val _estado = MutableStateFlow<EstadoLogin>(EstadoLogin.Inicial)
    val estado: StateFlow<EstadoLogin> = _estado

    fun iniciarSesion(email: String, password: String) {
        val errorValidacion = validarCampos(email, password)
        if (errorValidacion != null) {
            _estado.value = EstadoLogin.Error(errorValidacion)
            return
        }
        _estado.value = EstadoLogin.Cargando
        viewModelScope.launch {
            try {
                SupabaseClientProvider.client.auth.signInWith(Email) {
                    this.email = email
                    this.password = password
                }
                val token = SupabaseClientProvider.client.auth.currentSessionOrNull()?.accessToken
                if (token == null) {
                    _estado.value = EstadoLogin.Error("No se pudo iniciar sesión")
                    return@launch
                }
                sesionStore.guardarToken(token)
                _estado.value = EstadoLogin.Exitoso
            } catch (e: CancellationException) {
                throw e
            } catch (e: AuthRestException) {
                // supabase-kt lanza AuthRestException con un AuthErrorCode tipado.
                // Solo InvalidCredentials es un rechazo genuino de credenciales — todo
                // lo demás (y en particular el rate limit de Supabase Auth, que este
                // proyecto ya ha disparado en producción) NO es "contraseña incorrecta":
                // decirle eso a un empleado que solo tuvo la mala suerte de compartir
                // NAT con sus compañeros lo empuja a cambiar una contraseña que nunca
                // tuvo mal.
                _estado.value = when (e.errorCode) {
                    AuthErrorCode.InvalidCredentials ->
                        EstadoLogin.Error("Correo o contraseña incorrectos")
                    AuthErrorCode.OverRequestRateLimit,
                    AuthErrorCode.OverEmailSendRateLimit,
                    AuthErrorCode.OverSmsSendRateLimit ->
                        EstadoLogin.Error("Demasiados intentos. Intenta de nuevo en unos minutos.")
                    else ->
                        EstadoLogin.Error("No se pudo conectar. Intenta de nuevo en unos minutos.")
                }
            } catch (e: Exception) {
                // Fallas de red (sin señal, DNS, timeout) no son un rechazo de
                // credenciales — no hay que decirle al empleado que su contraseña
                // está mal cuando el problema es que no hay conexión.
                _estado.value = EstadoLogin.Error("No se pudo conectar. Intenta de nuevo en unos minutos.")
            }
        }
    }
}
