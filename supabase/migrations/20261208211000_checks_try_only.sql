do $$
declare
  unsupported_currencies text;
begin
  select string_agg(format('%s (%s)', currency, record_count), ', ')
    into unsupported_currencies
    from (
      select currency, count(*) as record_count
      from public.checks
      where currency <> 'TRY'
      group by currency
      order by currency
    ) unsupported;

  if unsupported_currencies is not null then
    raise exception 'Cannot restrict cheques to TRY while non-TRY rows exist: %. Review existing rows; this migration does not convert or relabel amounts.', unsupported_currencies;
  end if;
end $$;

alter table public.checks
  add constraint checks_currency_try_check check (currency = 'TRY');
