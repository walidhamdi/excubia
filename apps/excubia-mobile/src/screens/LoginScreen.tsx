import React from 'react'
import { View, Text, TextInput, TouchableOpacity, StatusBar } from 'react-native'
import { C } from '../constants/colors'
import { s } from '../styles'

export function LoginScreen({ loginForm, setLoginForm, loginError, onLogin }: {
  loginForm: { email: string; password: string }
  setLoginForm: React.Dispatch<React.SetStateAction<{ email: string; password: string }>>
  loginError: string
  onLogin: () => void
}) {
  return (
    <View style={s.container}>
      <StatusBar barStyle="light-content" />
      <View style={s.loginBox}>
        <Text style={s.logoText}>EXCUBIA</Text>
        <Text style={s.logoSub}>FACTORY AI SUPERVISOR</Text>

        <View style={{ marginTop: 30 }}>
          <Text style={s.label}>Email</Text>
          <TextInput style={s.input} value={loginForm.email} onChangeText={v => setLoginForm(p => ({ ...p, email: v }))}
            placeholder="ahmed@excubia.ai" placeholderTextColor={C.td} keyboardType="email-address" autoCapitalize="none" />

          <Text style={s.label}>Mot de passe</Text>
          <TextInput style={s.input} value={loginForm.password} onChangeText={v => setLoginForm(p => ({ ...p, password: v }))}
            placeholder="••••••••" placeholderTextColor={C.td} secureTextEntry />

          {loginError ? <Text style={s.error}>{loginError}</Text> : null}

          <TouchableOpacity style={s.btnPrimary} onPress={onLogin}>
            <Text style={s.btnPrimaryText}>Se connecter</Text>
          </TouchableOpacity>
        </View>

        <Text style={{ color: C.td, fontSize: 10, textAlign: 'center', marginTop: 20 }}>Powered by FIXTRONIX</Text>
      </View>
    </View>
  )
}
