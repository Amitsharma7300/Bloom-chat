import React from 'react';
import { Image, type ImageSourcePropType, type ImageStyle, type StyleProp } from 'react-native';
import { avatarFor } from '../lib/avatars';
import type { Gender } from '../types/chat';

interface Props {
  avatar?: string | null;
  gender: Gender;
  style?: StyleProp<ImageStyle>;
  blurRadius?: number;
}

const portraitSources: Record<Gender, ImageSourcePropType[]> = {
  Woman: [
    require('../../assets/images/avatar-woman.png'), require('../../assets/images/avatar-woman-2.png'),
    require('../../assets/images/avatar-woman-3.png'), require('../../assets/images/avatar-woman-4.png'),
    require('../../assets/images/avatar-woman-5.png'), require('../../assets/images/avatar-woman-6.png'),
    require('../../assets/images/avatar-woman-7.png'), require('../../assets/images/avatar-woman-8.png'),
    require('../../assets/images/avatar-woman-9.png'), require('../../assets/images/avatar-woman-10.png'),
  ],
  Man: [
    require('../../assets/images/avatar-man.png'), require('../../assets/images/avatar-man-2.png'),
    require('../../assets/images/avatar-man-3.png'), require('../../assets/images/avatar-man-4.png'),
    require('../../assets/images/avatar-man-5.png'), require('../../assets/images/avatar-man-6.png'),
    require('../../assets/images/avatar-man-7.png'), require('../../assets/images/avatar-man-8.png'),
    require('../../assets/images/avatar-man-9.png'), require('../../assets/images/avatar-man-10.png'),
    require('../../assets/images/avatar-man-11.png'), require('../../assets/images/avatar-man-12.png'),
    require('../../assets/images/avatar-man-13.png'),
    require('../../assets/images/avatar-man-14.png'),
  ],
  Other: [require('../../assets/images/avatar-other.png')],
};

export default function PersonAvatar({ avatar, gender, style, blurRadius }: Props) {
  const preferred = avatarFor(gender, avatar);
  const variant = Number(preferred.split('/').pop());
  return <Image source={preferred.startsWith('data:image/') ? { uri: preferred } : portraitSources[gender][variant] ?? portraitSources[gender][0]} style={style} blurRadius={blurRadius} resizeMode="cover" resizeMethod="resize" />;
}
