create table holidays (
  pais text not null,
  fecha date not null,
  nombre text not null,
  primary key (pais, fecha)
);
