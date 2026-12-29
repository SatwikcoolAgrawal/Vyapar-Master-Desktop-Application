import { useLocation, useParams } from 'react-router-dom';
import { Loadable } from '../../components/ui';
import { useApi } from '../../lib/useApi';
import EntryEditor from './EntryEditor';

function EntryLoader({ id, draft, start }) {
  const request = useApi(async () => {
    const { parties, products, entries, settings } = window.UserAPI;
    const [partyList, productList, business, entry] = await Promise.all([
      parties.list(),
      products.list(),
      settings.get(),
      id ? entries.get(Number(id)) : undefined,
    ]);
    return { partyList, productList, business, entry };
  });
  return <Loadable request={request}>{(data) => <EntryEditor {...data} draft={draft} start={start} />}</Loadable>;
}

export default function Form() {
  const { id } = useParams();
  const { key, state } = useLocation();
  const draft = id ? undefined : state?.draft;
  const start = id ? undefined : state?.start;
  return <EntryLoader key={id ?? (draft || start ? key : 'new')} id={id} draft={draft} start={start} />;
}
