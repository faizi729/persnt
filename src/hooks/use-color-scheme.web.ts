import { useSyncExternalStore } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

/**
 * To support static rendering, the colour scheme has to be read on the client.
 * `useSyncExternalStore` gives us "are we hydrated yet?" without setting state
 * during an effect, and without a hydration mismatch on the server-rendered pass.
 */
const subscribe = () => () => undefined;
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function useColorScheme() {
  const hydrated = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);
  const colorScheme = useRNColorScheme();

  return hydrated ? colorScheme : 'light';
}

