package com.popelry.watch.wear

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.wear.compose.material.MaterialTheme

/**
 * Watch entry point.
 *
 * The screen renders the preview state for now; the live read goes through
 * `com.popelry.watch.WatchApiClient` in the `core` module once the wrist has a
 * backend URL to point at. Keeping the network layer in `core` is what lets the
 * whole contract be tested without a device.
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                ExpertListScreen(state = previewState())
            }
        }
    }
}
