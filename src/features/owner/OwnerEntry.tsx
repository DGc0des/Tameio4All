import { useState } from 'react';
import { AUTH_STORAGE_KEY } from '../../data/local/authStorage';
import { removeKey } from '../../data/local/storage';
import { createOwnerApi } from '../../data/remote/owner';
import { getSupabase } from '../../data/remote/supabase';
import { OwnerApp, type OwnerAppProps } from './OwnerApp';

/** Lazy-loaded entry: the only place the real supabase client is created. Never imported by tests. */
export default function OwnerEntry(props: Omit<OwnerAppProps, 'api'>) {
  const [api] = useState(() => {
    const client = getSupabase(props.store);
    return client ? createOwnerApi(client, () => removeKey(props.store, AUTH_STORAGE_KEY)) : null;
  });
  return <OwnerApp {...props} api={api} />;
}
