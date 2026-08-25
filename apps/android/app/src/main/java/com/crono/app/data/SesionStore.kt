package com.crono.app.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.dataStore by preferencesDataStore(name = "crono_sesion")
private val CLAVE_TOKEN = stringPreferencesKey("access_token")

class SesionStore(private val context: Context) {
    val tokenActual: Flow<String?> = context.dataStore.data.map { it[CLAVE_TOKEN] }

    suspend fun guardarToken(token: String) {
        context.dataStore.edit { it[CLAVE_TOKEN] = token }
    }

    suspend fun borrarToken() {
        context.dataStore.edit { it.remove(CLAVE_TOKEN) }
    }
}
