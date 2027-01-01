import type { ComponentType } from 'react';
import type { ScreenId } from '../../game/contract';
import BoardScreen from '../board/BoardScreen';
import FinalScreen from '../final/FinalScreen';
import InterrogationScreen from '../interrogation/InterrogationScreen';
import StoryScreen from '../story/StoryScreen';

export const screenOrder: ScreenId[] = ['story', 'board', 'interrogation', 'final'];

export const screenComponents: Record<ScreenId, ComponentType> = {
  story: StoryScreen,
  board: BoardScreen,
  interrogation: InterrogationScreen,
  final: FinalScreen,
};
