package bo.com.gemmatex.gemmatex_asistencia

import android.content.Intent
import androidx.core.content.FileProvider
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

// FlutterFragmentActivity: lo necesita local_auth (huella o rostro al marcar).
class MainActivity : FlutterFragmentActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // La version nueva de la app (ADR-113): Dart baja el APK a esta carpeta y
        // aca se abre el instalador de Android, que pide confirmar a la persona.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "bo.com.gemmatex/actualizacion").setMethodCallHandler { call, result ->
            when (call.method) {
                "carpeta" -> result.success(carpetaDeActualizacion().absolutePath)
                "instalar" -> {
                    val archivo = call.argument<String>("ruta")?.let { File(it) }
                    // Solo lo que esta en esa carpeta: es lo unico que comparte el FileProvider.
                    if (archivo == null || !archivo.isFile || archivo.parentFile?.canonicalPath != carpetaDeActualizacion().canonicalPath) {
                        result.error("sin_archivo", "No esta la version bajada", null)
                    } else {
                        try {
                            val uri = FileProvider.getUriForFile(this, "$packageName.actualizacion", archivo)
                            startActivity(
                                Intent(Intent.ACTION_VIEW)
                                    .setDataAndType(uri, "application/vnd.android.package-archive")
                                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
                            )
                            result.success(true)
                        } catch (e: Exception) {
                            result.error("no_abre", e.message, null)
                        }
                    }
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun carpetaDeActualizacion(): File = File(cacheDir, "actualizacion").apply { mkdirs() }
}

/** El FileProvider propio de la actualizacion: con su nombre no choca con el de otros plugins. */
class ActualizacionProvider : FileProvider()
