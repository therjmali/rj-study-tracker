/**
 * Typed AI Portal provider registry.
 * Extensible so additional web or API engines can be registered without modifying the switcher UI.
 */
import {
  ALLOWLIST_HOSTS,
  PORTAL_PROVIDERS,
  getPortalProvider as getBaseProvider,
  isExternalProviderId,
  isUrlAllowed,
  type PortalProviderId,
  type PortalProviderMeta,
} from './portalLogic.mjs';

export type { PortalProviderId, PortalProviderMeta };
export { ALLOWLIST_HOSTS, isExternalProviderId, isUrlAllowed };

export interface AiPortalProvider extends PortalProviderMeta {
  /** Optional custom allowlist hosts required only for this provider. */
  extraHosts?: string[];
}

const customProviders: AiPortalProvider[] = [];

export function registerPortalProvider(provider: AiPortalProvider): void {
  if (!provider?.id) return;
  const idx = customProviders.findIndex(p => p.id === provider.id);
  if (idx >= 0) customProviders[idx] = provider;
  else customProviders.push(provider);
}

export function getPortalProviders(): AiPortalProvider[] {
  return [...PORTAL_PROVIDERS, ...customProviders];
}

export function getPortalProvider(id: string): AiPortalProvider {
  return getBaseProvider(id, customProviders) as AiPortalProvider;
}
