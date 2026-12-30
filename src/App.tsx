/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { FoodPickerView } from './components/FoodPickerView';
import { HomeView } from './components/HomeView';
import { LifeManagementView, type LifeTab } from './components/LifeManagementView';
import { LifeMateLogo } from './components/LifeMateLogo';
import type { PageId } from './types';

interface AppRoute {
  page: PageId;
  lifeTab: LifeTab;
}

function parseRouteFromHash(hash: string): AppRoute {
  const cleaned = hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (cleaned === 'food') {
    return { page: 'food', lifeTab: 'sleep' };
  }
  if (cleaned === 'life/water') {
    return { page: 'life', lifeTab: 'water' };
  }
  if (cleaned === 'life' || cleaned === 'life/sleep') {
    return { page: 'life', lifeTab: 'sleep' };
  }
  return { page: 'home', lifeTab: 'sleep' };
}

function routeToHash(route: AppRoute): string {
  if (route.page === 'food') {
    return '#food';
  }
  if (route.page === 'life') {
    return route.lifeTab === 'water' ? '#life/water' : '#life/sleep';
  }
  return '#home';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined'
      ? parseRouteFromHash(window.location.hash)
      : { page: 'home', lifeTab: 'sleep' }
  );

  useEffect(() => {
    const syncFromLocation = () => {
      setRoute(parseRouteFromHash(window.location.hash));
    };
    window.addEventListener('hashchange', syncFromLocation);
    window.addEventListener('popstate', syncFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncFromLocation);
      window.removeEventListener('popstate', syncFromLocation);
    };
  }, []);

  const updateRoute = (next: AppRoute, scrollTop = true) => {
    setRoute(next);
    const nextHash = routeToHash(next);
    if (window.location.hash !== nextHash) {
      window.history.pushState(null, '', nextHash);
    }
    if (scrollTop) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const navigateTo = (page: PageId) => {
    updateRoute({
      page,
      lifeTab: route.lifeTab,
    });
  };

  const handleLifeTabChange = (lifeTab: LifeTab) => {
    updateRoute({ page: 'life', lifeTab }, false);
  };

  return (
    <div className="min-h-[100dvh] flex flex-col">
      <header className="sticky top-0 z-20 w-full backdrop-blur-md bg-[var(--color-cream)]/85 border-b border-[rgba(89,118,85,0.08)]">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-center sm:justify-between px-5 sm:px-8">
          <LifeMateLogo onClick={route.page !== 'home' ? () => navigateTo('home') : undefined} />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-5 py-8 sm:px-8 sm:py-12">
        {route.page === 'home' ? (
          <HomeView key="home" onNavigate={(page) => navigateTo(page)} />
        ) : route.page === 'food' ? (
          <FoodPickerView key="food" onBack={() => navigateTo('home')} />
        ) : (
          <LifeManagementView
            key="life"
            activeTab={route.lifeTab}
            onTabChange={handleLifeTabChange}
            onBack={() => navigateTo('home')}
          />
        )}
      </main>
    </div>
  );
}
