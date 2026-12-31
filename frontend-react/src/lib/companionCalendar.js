import {apiFetch} from './api.js';

// Reuse a fresh wider range without copying another plan's blocks or changing its cache age.
export function rangeOptions(client, plan, start, end, shared = true) {
  const staleTime = shared ? 15000 : 120000;
  const path = plan === 'global' ? 'global' : 'plans/' + encodeURIComponent(plan) + '/blocks';
  const key = ['companion-blocks', plan, start, end];
  const options = {
    queryKey: key,
    queryFn: ({signal}) => apiFetch('/api/companion/' + path + '?start_date=' + start + '&end_date=' + end, {signal}, client.getQueryData(key)),
    enabled: Boolean(plan && start && end),
    staleTime,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  };
  if (!plan || plan === 'global' || client.getQueryData(key)) return options;
  const ranges = client.getQueryCache().findAll({queryKey: ['companion-blocks', plan]});
  const covering = ranges.filter(({queryKey:k, state}) =>
    k.length === 4 && k[2] <= start && k[3] >= end && state.data?.blocks &&
    !state.isInvalidated && Date.now() - state.dataUpdatedAt < staleTime
  ).sort((a,b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0];
  if (covering) {
    const within = b => b.block_date >= start && b.block_date <= end;
    const data = covering.state.data;
    options.initialData = () => ({...data, blocks:data.blocks.filter(within),
      busy_blocks:(data.busy_blocks || []).filter(within)});
    options.initialDataUpdatedAt = covering.state.dataUpdatedAt;
  }
  return options;
}

export function refreshProgress(client, plan, date) {
  // Progress changes do not change plan membership, block counts or busy times.
  client.invalidateQueries({queryKey:['companion-dashboard']});
  client.invalidateQueries({predicate: ({queryKey:[kind, id, start, end]}) =>
    (kind === 'companion-blocks' || kind === 'companion-analytics') &&
    (id === plan || id === 'global') && (!date || (start <= date && date <= end))
  });
}
