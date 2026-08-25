package com.crono.app.ui.login

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LoginViewModelTest {
    @Test
    fun `campos vacios devuelven mensaje de error`() {
        assertEquals("Ingresa tu correo y tu contraseña", validarCampos("", ""))
        assertEquals("Ingresa tu correo y tu contraseña", validarCampos("a@b.com", ""))
        assertEquals("Ingresa tu correo y tu contraseña", validarCampos("", "clave123"))
    }

    @Test
    fun `campos completos no devuelven error`() {
        assertNull(validarCampos("a@b.com", "clave123"))
    }
}
