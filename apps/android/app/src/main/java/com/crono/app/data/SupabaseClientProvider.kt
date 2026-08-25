package com.crono.app.data

import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.createSupabaseClient

private const val SUPABASE_URL = "https://ibpmvipsnvjttjbxfklm.supabase.co"
private const val SUPABASE_ANON_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlicG12aXBzbnZqdHRqYnhma2xtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODczMTQ1MTUsImV4cCI6MjEwMjg5MDUxNX0.priM906BDTeLmA9cZQs-maXOIYLsHJIVTUAebhPZuKg"

object SupabaseClientProvider {
    val client: SupabaseClient by lazy {
        createSupabaseClient(supabaseUrl = SUPABASE_URL, supabaseKey = SUPABASE_ANON_KEY) {
            install(Auth) {
                alwaysAutoRefresh = false
                autoLoadFromStorage = false
            }
        }
    }
}
