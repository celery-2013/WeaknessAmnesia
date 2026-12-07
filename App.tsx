import React, { useRef } from 'react';
import { NavigationContainer, type NavigationContainerRef } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { TouchableOpacity, View } from 'react-native';
import { Dumbbell, Home, Settings as SettingsIcon, Layers } from 'lucide-react-native';
import { StatusBar } from 'expo-status-bar';

import { DataLayerProvider } from './src/providers/DataLayerProvider';
import { useI18n } from './src/providers/I18nProvider';
import { T } from './src/ui/theme';
import HomeScreen from './screens/HomeScreen';
import ActiveWorkoutScreen from './screens/ActiveWorkoutScreen';
import SearchExerciseScreen from './screens/SearchExerciseScreen';
import ExerciseDetailScreen from './screens/ExerciseDetailScreen';
import ExerciseEditorScreen from './screens/ExerciseEditorScreen';
import SettingsScreen from './screens/SettingsScreen';
import TemplatesScreen from './screens/TemplatesScreen';

// Navigation types
type RootStackParamList = {
  Main: undefined;
  ActiveWorkout: undefined;
  SearchExercise: undefined;
  ExerciseDetail: { exerciseId: string };
  ExerciseEditor: { exerciseId?: string; onSaved?: (ex: any) => void };
  EditSession: { editWorkoutId: string };
};

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator<RootStackParamList>();

// Floating center button — starts / resumes a workout
function CustomTabBarButton({ navigationRef }: {
  navigationRef: React.RefObject<NavigationContainerRef<RootStackParamList> | null>
}) {
  return (
    <TouchableOpacity
      style={{ top: -20, justifyContent: 'center', alignItems: 'center' }}
      onPress={() => navigationRef.current?.navigate('ActiveWorkout')}
    >
      <View style={{
        width: 62, height: 62, borderRadius: 31,
        backgroundColor: T.accent,
        justifyContent: 'center', alignItems: 'center',
        borderWidth: 3, borderColor: T.bg,
        shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.4, shadowRadius: 5, elevation: 6,
      }}>
        <Dumbbell color={T.text} size={30} />
      </View>
    </TouchableOpacity>
  );
}

function TabNavigator({ navigationRef }: {
  navigationRef: React.RefObject<NavigationContainerRef<RootStackParamList> | null>
}) {
  const { t } = useI18n();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: T.card,
          borderTopWidth: 0,
          height: 80,
          paddingBottom: 20,
        },
        tabBarActiveTintColor: T.accent,
        tabBarInactiveTintColor: T.textFaint,
      }}
    >
      <Tab.Screen
        name="HomeTab"
        component={HomeScreen}
        options={{
          tabBarIcon: ({ color }) => <Home color={color} size={24} />,
          tabBarLabel: t('tab.home'),
        }}
      />
      <Tab.Screen
        name="StartWorkoutDummy"
        component={View}
        options={{
          tabBarButton: () => <CustomTabBarButton navigationRef={navigationRef} />,
        }}
      />
      <Tab.Screen
        name="TemplatesTab"
        component={TemplatesScreen}
        options={{
          tabBarIcon: ({ color }) => <Layers color={color} size={24} />,
          tabBarLabel: t('tab.templates'),
        }}
      />
      <Tab.Screen
        name="SettingsTab"
        component={SettingsScreen}
        options={{
          tabBarIcon: ({ color }) => <SettingsIcon color={color} size={24} />,
          tabBarLabel: t('tab.settings'),
        }}
      />
    </Tab.Navigator>
  );
}

export default function App() {
  const navigationRef = useRef<NavigationContainerRef<RootStackParamList>>(null);

  return (
    <DataLayerProvider>
      <NavigationContainer ref={navigationRef}>
        <StatusBar style="light" />
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Main">
            {() => <TabNavigator navigationRef={navigationRef} />}
          </Stack.Screen>
          <Stack.Screen
            name="ActiveWorkout"
            component={ActiveWorkoutScreen}
            options={{ presentation: 'fullScreenModal' }}
          />
          <Stack.Screen
            name="SearchExercise"
            component={SearchExerciseScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="ExerciseDetail"
            component={ExerciseDetailScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="ExerciseEditor"
            component={ExerciseEditorScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="EditSession"
            component={ActiveWorkoutScreen}
            options={{ presentation: 'fullScreenModal' }}
          />
        </Stack.Navigator>
      </NavigationContainer>
    </DataLayerProvider>
  );
}
