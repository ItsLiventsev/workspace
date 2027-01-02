import { LockScreen } from '../LockScreen';
import {
  createAppLockState,
  normalizeAppLockConfig,
  type AppLockConfig,
  type AppLockState,
} from '../../core/appLock';
import { buildWebAuthnRequestOptions, isWebAuthnAvailable } from '../../core/privacy';

export interface LockGateProps {
  config: AppLockConfig;
  state: AppLockState;
  setLockState: (updater: AppLockState | ((prev: AppLockState) => AppLockState)) => void;
  setLockConfig: (updater: AppLockConfig | ((prev: AppLockConfig) => AppLockConfig)) => void;
}

/** Экран блокировки приложения (заменяет рабочее пространство, пока app-lock активен). */
export function LockGate({ config, state, setLockState, setLockConfig }: LockGateProps) {
  return (
    <div class="app" data-locked="true">
      <LockScreen
        config={config}
        state={state}
        onChange={setLockState}
        onUnlocked={({ state: unlocked }) => setLockState(unlocked)}
        onReset={() => {
          setLockConfig(normalizeAppLockConfig({ enabled: false }));
          setLockState(createAppLockState());
        }}
        biometricAvailable={config.biometric && isWebAuthnAvailable()}
        onBiometric={async () => {
          try {
            if (typeof navigator === 'undefined' || !navigator.credentials) return false;
            const publicKey = buildWebAuthnRequestOptions(
              location.hostname || 'itsnotes.local',
            ) as unknown as PublicKeyCredentialRequestOptions;
            const cred = await navigator.credentials.get({ publicKey });
            return !!cred;
          } catch {
            return false;
          }
        }}
      />
    </div>
  );
}
