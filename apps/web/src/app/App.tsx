import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useStore } from '../lib/store';
import { Layout } from './Layout';
import { LoginScreen } from '../features/auth/LoginScreen';
import { ForcePasswordScreen } from '../features/auth/ForcePasswordScreen';
import { HomeScreen } from '../features/home/HomeScreen';
import { MovementsScreen } from '../features/movements/MovementsScreen';
import { CategoriesScreen } from '../features/categories/CategoriesScreen';
import { AccountsScreen } from '../features/accounts/AccountsScreen';
import { RecurringScreen } from '../features/recurring/RecurringScreen';
import { SharedScreen } from '../features/shared/SharedScreen';
import { TrucoScreen } from '../features/truco/TrucoScreen';
import { NecroScreen } from '../features/necro/NecroScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { AdminScreen } from '../features/admin/AdminScreen';

export function App() {
  const status = useStore((s) => s.status);
  const bootError = useStore((s) => s.bootError);
  const boot = useStore((s) => s.boot);
  const isAdmin = useStore((s) => s.user?.role === 'admin');
  const necroOnly = useStore((s) => !!s.user?.necroOnly);
  const mustChange = useStore((s) => !!s.user?.mustChangePassword);
  // En el subdominio del necroprode (o con una cuenta de amigo) se ve solo el juego
  const necroHost = location.hostname.startsWith('necroprode');

  useEffect(() => {
    void boot();
  }, [boot]);

  if (status === 'loading') {
    return (
      <div className="splash">
        <img src="/favicon.svg" alt="" width={96} height={96} />
        <p>Un segundito…</p>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="splash">
        <img src="/favicon.svg" alt="" width={96} height={96} />
        <p>{bootError ?? 'No pudimos conectarnos.'}</p>
        <button type="button" className="btn-primary" onClick={() => void boot()}>
          Probar de nuevo
        </button>
      </div>
    );
  }

  if (status === 'anon') return necroHost ? <LoginScreen title="Necroprode Pobreza" icon="💀" lead="Entrá con el usuario y la contraseña que te pasó el admin." /> : <LoginScreen />;

  if (mustChange) return necroHost || necroOnly ? <ForcePasswordScreen title="Necroprode Pobreza" icon="💀" /> : <ForcePasswordScreen />;

  if (necroHost || necroOnly) {
    return (
      <BrowserRouter>
        <Routes>
          {isAdmin && necroHost && <Route path="admin" element={<AdminScreen />} />}
          <Route path="*" element={<NecroScreen standalone />} />
        </Routes>
      </BrowserRouter>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        {isAdmin && <Route path="admin" element={<AdminScreen />} />}
        <Route element={<Layout />}>
          <Route index element={<HomeScreen />} />
          <Route path="movimientos" element={<MovementsScreen />} />
          <Route path="cuentas" element={<AccountsScreen />} />
          <Route path="categorias" element={<CategoriesScreen />} />
          <Route path="fijos" element={<RecurringScreen />} />
          <Route path="compartidos" element={<SharedScreen />} />
          <Route path="truco" element={<TrucoScreen />} />
          <Route path="necroprode" element={<NecroScreen />} />
          <Route path="yo" element={<SettingsScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
