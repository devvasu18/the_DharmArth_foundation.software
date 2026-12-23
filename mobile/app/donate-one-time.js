import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

export default function DonateOneTimeDeepLink() {
  const params = useLocalSearchParams();
  const ref = params?.ref || params?.motivator;

  return (
    <Redirect
      href={{
        pathname: '/(tabs)/donate',
        params: {
          mode: 'one-time',
          ...(ref ? { ref: String(ref) } : {}),
        },
      }}
    />
  );
}
