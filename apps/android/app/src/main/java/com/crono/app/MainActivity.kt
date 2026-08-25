package com.crono.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.crono.app.data.SesionStore
import com.crono.app.ui.fichaje.FichajeScreen
import com.crono.app.ui.login.LoginScreen
import com.crono.app.ui.theme.CronoTheme
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val sesionStore = SesionStore(applicationContext)
        val haySesion = runBlocking { sesionStore.tokenActual.first() != null }
        val destinoInicial = if (haySesion) "fichaje" else "login"

        setContent {
            CronoTheme {
                Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    val navController = rememberNavController()
                    NavHost(navController = navController, startDestination = destinoInicial) {
                        composable("login") {
                            LoginScreen(alIniciarSesion = {
                                navController.navigate("fichaje") {
                                    popUpTo("login") { inclusive = true }
                                }
                            })
                        }
                        composable("fichaje") {
                            FichajeScreen(alCerrarSesion = {
                                navController.navigate("login") {
                                    popUpTo("fichaje") { inclusive = true }
                                }
                            })
                        }
                    }
                }
            }
        }
    }
}
