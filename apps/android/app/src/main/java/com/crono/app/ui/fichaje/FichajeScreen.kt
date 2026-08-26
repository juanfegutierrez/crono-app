package com.crono.app.ui.fichaje

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.crono.app.data.horaColombia

@Composable
fun FichajeScreen(viewModel: FichajeViewModel = viewModel(), alCerrarSesion: () -> Unit) {
    val estado by viewModel.estado.collectAsState()

    LaunchedEffect(Unit) { viewModel.cargar() }

    when (val estadoActual = estado) {
        is EstadoFichaje.Cargando -> {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
        }
        is EstadoFichaje.NoAutorizado -> {
            Column(
                modifier = Modifier.fillMaxSize().padding(24.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(estadoActual.mensaje)
                Spacer(modifier = Modifier.height(16.dp))
                Button(onClick = { viewModel.cerrarSesion(alCerrarSesion) }) {
                    Text("Volver a ingresar")
                }
            }
        }
        is EstadoFichaje.SoloWeb -> {
            val rolLegible = when (estadoActual.rol) {
                "owner" -> "dueño"
                "admin" -> "administrador"
                else -> estadoActual.rol
            }
            Column(
                modifier = Modifier.fillMaxSize().padding(24.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text("Tu cuenta ($rolLegible) administra la organización.")
                Spacer(modifier = Modifier.height(8.dp))
                Text("Usa la web de Crono para ver calendarios y aprobar fichajes.")
                Spacer(modifier = Modifier.height(16.dp))
                Button(onClick = { viewModel.cerrarSesion(alCerrarSesion) }) {
                    Text("Cerrar sesión")
                }
            }
        }
        is EstadoFichaje.ErrorCarga -> {
            Column(
                modifier = Modifier.fillMaxSize().padding(24.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(estadoActual.mensaje, color = MaterialTheme.colorScheme.error)
                Spacer(modifier = Modifier.height(16.dp))
                Button(onClick = { viewModel.cargar() }) {
                    Text("Reintentar")
                }
            }
        }
        is EstadoFichaje.Listo -> {
            val f = estadoActual.fichajeHoy
            Column(modifier = Modifier.fillMaxSize().padding(24.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(estadoActual.organizacion, style = MaterialTheme.typography.titleMedium)
                    TextButton(onClick = { viewModel.cerrarSesion(alCerrarSesion) }) {
                        Text("Cerrar sesión")
                    }
                }
                Spacer(modifier = Modifier.height(24.dp))
                Text("Jornada de hoy", style = MaterialTheme.typography.headlineSmall)
                Spacer(modifier = Modifier.height(8.dp))
                Text("Ingreso: ${horaColombia(f?.ingreso)}")
                Text("Salida a almuerzo: ${horaColombia(f?.salida_almuerzo)}")
                Text("Regreso de almuerzo: ${horaColombia(f?.regreso_almuerzo)}")
                Text("Salida: ${horaColombia(f?.salida)}")
                Spacer(modifier = Modifier.height(24.dp))

                if (estadoActual.error != null) {
                    Text(estadoActual.error, color = MaterialTheme.colorScheme.error)
                    Spacer(modifier = Modifier.height(8.dp))
                }

                Button(
                    onClick = { viewModel.marcar("ingreso") },
                    enabled = !estadoActual.marcando && f?.ingreso == null,
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Marcar ingreso") }
                Spacer(modifier = Modifier.height(8.dp))
                Button(
                    onClick = { viewModel.marcar("salida_almuerzo") },
                    enabled = !estadoActual.marcando && f?.ingreso != null && f.salida_almuerzo == null && f.salida == null,
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Marcar salida a almuerzo") }
                Spacer(modifier = Modifier.height(8.dp))
                Button(
                    onClick = { viewModel.marcar("regreso_almuerzo") },
                    enabled = !estadoActual.marcando && f?.salida_almuerzo != null && f.regreso_almuerzo == null,
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Marcar regreso de almuerzo") }
                Spacer(modifier = Modifier.height(8.dp))
                Button(
                    onClick = { viewModel.marcar("salida") },
                    enabled = !estadoActual.marcando && f?.ingreso != null && f.salida == null &&
                        !(f.salida_almuerzo != null && f.regreso_almuerzo == null),
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Marcar salida") }
            }
        }
    }
}
