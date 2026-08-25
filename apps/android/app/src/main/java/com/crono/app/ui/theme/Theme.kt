package com.crono.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable

private val EsquemaClaro = lightColorScheme(
    primary = AzulCrono,
    secondary = AzulCronoClaro,
    background = FondoClaro,
)

private val EsquemaOscuro = darkColorScheme(
    primary = AzulCronoClaro,
    secondary = AzulCrono,
)

@Composable
fun CronoTheme(content: @Composable () -> Unit) {
    val colorScheme = if (isSystemInDarkTheme()) EsquemaOscuro else EsquemaClaro
    MaterialTheme(colorScheme = colorScheme, content = content)
}
