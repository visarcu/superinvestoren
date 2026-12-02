import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { getInvestorPhoto } from '../lib/investorPhotos';
import { theme } from '../lib/theme';

interface Props {
  slug: string;
  name: string;
  size?: number;
}

/** Rundes Investorenbild, verkleinert geladen. Ohne Bild oder bei Ladefehler die Initialen. */
export default function InvestorAvatar({ slug, name, size = 40 }: Props) {
  const [failed, setFailed] = useState(false);
  const uri = failed ? null : getInvestorPhoto(slug, size);
  const initials = name.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <View
      style={{
        width: size, height: size, borderRadius: size / 2,
        backgroundColor: theme.bg.cardElevated,
        alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
      }}
    >
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size }} onError={() => setFailed(true)} />
      ) : (
        <Text style={{ color: theme.text.secondary, fontSize: Math.round(size * 0.34), fontFamily: theme.family.display }}>{initials}</Text>
      )}
    </View>
  );
}
