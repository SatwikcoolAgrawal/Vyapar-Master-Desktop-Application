import { useLocation, useParams } from 'react-router-dom';
import { Loadable } from '../../components/ui';
import { useApi } from '../../lib/useApi';
import EntryEditor from './EntryEditor';

function EntryLoader({ id, draft }) {
  const request = useApi(async () => {
    const { parties, products, entries, settings } = window.UserAPI;
    const [partyList, productList, { businessGstin }, entry] = await Promise.all([
      parties.list(),
      products.list(),
      settings.get(),
      id ? entries.get(Number(id)) : undefined,
    ]);
    return { partyList, productList, businessGstin, entry };
  });
  return <Loadable request={request}>{(data) => <EntryEditor {...data} draft={draft} />}</Loadable>;
}

export default function Form() {
  const { id } = useParams();
  const { key, state } = useLocation();
  const draft = id ? undefined : state?.draft;
  return <EntryLoader key={id ?? (draft ? key : 'new')} id={id} draft={draft} />;
}
