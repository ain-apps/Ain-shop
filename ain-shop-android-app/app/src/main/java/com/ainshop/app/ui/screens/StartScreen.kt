package com.ainshop.app.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import com.ainshop.app.R
import com.ainshop.app.ui.AppViewModel
import com.ainshop.app.ui.theme.AinColors

// AIN Shop — the start screen, EXACTLY the iPhone test build's (phase 2, Dec 22, 2026).
// Nati's test: "no big button beginning, just says tap to talk, wrong." The iPhone
// opens on its native splash — the approved art, the gold eye-with-shopping-cart logo
// and "AinShop" in big gold letters on black, filling the whole screen
// (ain-shop-ios-wrapper-test127 ContentView.swift, Assets Splash@3x.png). This is the
// SAME image file (res/drawable-nodpi/splash.png, byte-identical), scaled to fill and
// cropped like SwiftUI's .scaledToFill() — nothing else on screen.
// Rules (build 130): NO timer and NO "page ready" hide — it stays until it is tapped.
// The whole screen is ONE button for TalkBack — "AIN Shop. Start", "Double tap
// anywhere to start talking." (the iPhone's VoiceOver label + hint). The tap buzzes,
// beeps, greets by name and starts listening (AppViewModel.start()).

const val START_LABEL = "AIN Shop. Start"
const val START_HINT = "Double tap anywhere to start talking."

@Composable
fun StartScreen(viewModel: AppViewModel) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(AinColors.BG)
            .clickable(onClickLabel = "start") { viewModel.start() }
            .clearAndSetSemantics {
                contentDescription = START_LABEL
                stateDescription = START_HINT
                role = Role.Button
                onClick(label = "start") { viewModel.start(); true }
            },
    ) {
        Image(
            painter = painterResource(R.drawable.splash),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
    }
}
