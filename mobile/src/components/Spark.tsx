import React from 'react';
import Svg, { Path, Defs, LinearGradient, Stop } from 'react-native-svg';
import { colors } from '../theme';

/** The 4-point PocketHQ spark, brand-gradient filled. */
export default function Spark({ size = 24 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Defs>
        <LinearGradient id="spark" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={colors.g1} />
          <Stop offset="0.5" stopColor={colors.g2} />
          <Stop offset="1" stopColor={colors.g3} />
        </LinearGradient>
      </Defs>
      <Path
        fill="url(#spark)"
        d="M12 0c.6 5.7 5.7 10.8 11.4 11.4C17.7 12 12.6 17.1 12 22.8 11.4 17.1 6.3 12 .6 11.4 6.3 10.8 11.4 5.7 12 0Z"
      />
    </Svg>
  );
}
