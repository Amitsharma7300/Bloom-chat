package com.indiery1235.bloomchatmobile

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.net.NetworkInterface
import java.util.Collections

class VpnDetectorModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "VpnDetectorModule"

  @ReactMethod
  fun isVpnActive(promise: Promise) {
    try {
      promise.resolve(detectVpn())
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun areNotificationsEnabled(promise: Promise) {
    try {
      promise.resolve(NotificationManagerCompat.from(reactApplicationContext).areNotificationsEnabled())
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  private fun detectVpn(): Boolean {
    val cm = reactApplicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
    if (cm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      val active = cm.activeNetwork
      if (active != null) {
        val activeCaps = cm.getNetworkCapabilities(active)
        if (activeCaps?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true) {
          return true
        }
      }
      @Suppress("DEPRECATION")
      for (network in cm.allNetworks) {
        val caps = cm.getNetworkCapabilities(network)
        if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
          return true
        }
      }
    }

    // Fallback: inspect active tunnel interfaces (tun, ppp, pptp, wg, ipsec)
    try {
      val interfaces = NetworkInterface.getNetworkInterfaces()
      if (interfaces != null) {
        for (intf in Collections.list(interfaces)) {
          if (!intf.isUp || intf.interfaceAddresses.isEmpty()) continue
          val name = intf.name.lowercase()
          if (name.startsWith("tun") || name.startsWith("ppp") || name.startsWith("pptp") || name.startsWith("wg") || name.startsWith("ipsec")) {
            return true
          }
        }
      }
    } catch (_: Exception) {
      // Ignore interface enumeration errors
    }

    return false
  }
}
