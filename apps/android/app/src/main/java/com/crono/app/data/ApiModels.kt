package com.crono.app.data

import kotlinx.serialization.Serializable

@Serializable
data class Organizacion(val nombre: String? = null)

@Serializable
data class Membresia(
    val org_id: String,
    val rol: String,
    val organizations: Organizacion? = null
)

@Serializable
data class MeResponse(
    val userId: String,
    val email: String? = null,
    val memberships: List<Membresia> = emptyList()
)

@Serializable
data class Fichaje(
    val id: String,
    val fecha: String,
    val ingreso: String? = null,
    val salida_almuerzo: String? = null,
    val regreso_almuerzo: String? = null,
    val salida: String? = null
)

@Serializable
data class TimeEntriesResponse(val entries: List<Fichaje> = emptyList())

@Serializable
data class MarcarRequest(val orgId: String, val tipo: String)

@Serializable
data class ErrorResponse(val error: String)
