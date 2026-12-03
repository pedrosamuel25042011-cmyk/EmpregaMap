function makeCompany(
  id, name, cnpj, sector, logoText, logoColor,
  neighborhood, address, cep, lat, lng,
  hasOpenJobs, openRolesCount, salaryGross, weeklyHours, schedule,
  seal, nightBonus, nightDetail, hazardPay, hazardDetail,
  va, vaAmount, healthPlan, healthDetail, vt, vtDetail,
  homeOffice, homeOfficeDetail,
  leadership, structure, pace, cultureSummary,
  busLines, whatsappRh, hrEmail, modStatus, ownerUid, openRoles
) {
  const hr = Math.round((salaryGross / (weeklyHours * 4.33)) * 100) / 100;
  const tier = hr >= 18.0 ? 'high' : (hr >= 11.5 ? 'medium' : 'low');
  const now = new Date().toISOString();
  return {
    id,
    name,
    cnpj,
    sector,
    logoText,
    logoColor,
    neighborhood,
    address,
    cep,
    city: 'Teresina',
    state: 'PI',
    lat,
    lng,
    hasOpenJobs,
    openRolesCount,
    openRoles,
    salaryGross,
    hourlyRate: hr,
    profitabilityTier: tier,
    verificationSeal: seal,
    schedule,
    weeklyHours,
    nightShiftBonus: nightBonus,
    nightShiftDetail: nightDetail,
    hazardPay,
    hazardDetail,
    benefits: {
      va, vaAmount,
      healthPlan, healthDetail,
      vt, vtDetail,
      homeOffice, homeOfficeDetail
    },
    culture: {
      leadership,
      structure,
      pace,
      summary: cultureSummary
    },
    busLines,
    whatsappRh,
    hrEmail,
    moderationStatus: modStatus,
    moderationLabel: modStatus === 'approved'
      ? 'Publicado Oficialmente'
      : 'Em Análise de Verificação (Prazo de 48h antes da publicação oficial)',
    ownerUserId: ownerUid,
    submittedByUserId: ownerUid,
    submittedAt: now,
    reviewDeadlineAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
    createdAt: now
  };
}

function getSeedCompanies() {
  return [
    makeCompany('comp-01', 'TechPiauí Soluções Digitais', '34.112.900/0001-18', 'Tecnologia & Software', 'TP', '#0F4C81', 'Ininga', 'Av. Homero Castelo Branco, 1420', '64049-650', -5.0668, -42.7872, true, 3, 4800, 40, '5x2', 'rh_confirmed', false, '', false, '', true, 950, true, 'Unimed Integral sem coparticipação', true, 'Auxílio Mobilidade R$ 220', true, 'Híbrido (3x semana remoto)', 4.6, 4.7, 'Colaborativo e orientado a entregas', 'Equipe enxuta, setup moderno e transparência total em faixas salariais.', ['401 - Ininga/Centro', '505 - Zoobotânico', '04 - Circular'], '5586999124400', 'rh@techpiaui.com.br', 'approved', 'usr-hr-01', [
      { title: 'Desenvolvedor(a) Full-Stack Pleno', department: 'Engenharia', vacancies: 2, salaryGross: 4800, hourlyRate: 27.71, schedule: '5x2', weeklyHours: 40 },
      { title: 'Analista de Dados & BI', department: 'Dados', vacancies: 1, salaryGross: 4400, hourlyRate: 25.40, schedule: '5x2', weeklyHours: 40 }
    ]),
    makeCompany('comp-02', 'Hospital São Lucas do Piauí', '12.445.800/0001-55', 'Saúde & Hospitalar', 'SL', '#0D9488', 'Centro', 'Rua Simplício Mendes, 920', '64000-110', -5.0875, -42.8112, true, 4, 3600, 36, '12x36', 'rh_confirmed', true, '+20% Adicional Noturno (22h-05h)', true, '+20% Insalubridade Grau Médio', true, 680, true, 'Plano Hospitalar Próprio', true, 'Vale-Transporte Integral', false, 'Presencial (Plantão)', 4.1, 4.3, 'Intenso, protocolos claros', 'Escala 12x36 organizada, pagamento em dia e adicional noturno e insalubridade respeitados.', ['104 - Cabral/Centro', '202 - Mocambinho', '05 - Circular'], '5586999012200', 'selecao@saolucaspi.com.br', 'approved', '', [
      { title: 'Técnico(a) de Enfermagem UTI', department: 'Assistencial', vacancies: 3, salaryGross: 3100, hourlyRate: 19.89, schedule: '12x36', weeklyHours: 36 },
      { title: 'Enfermeiro(a) Plantonista', department: 'Assistencial', vacancies: 1, salaryGross: 4500, hourlyRate: 28.87, schedule: '12x36', weeklyHours: 36 }
    ]),
    makeCompany('comp-03', 'Grupo Carvalho Logística & CD', '06.821.300/0001-90', 'Logística & Distribuição', 'GC', '#B45309', 'Distrito Industrial', 'Rod. BR-316, Km 07 - Polo Industrial', '64026-000', -5.1462, -42.7795, true, 6, 2450, 44, '6x1', 'collaborative_verified', true, '+20% no 3º Turno (23h-06h)', false, '', true, 620, true, 'Plano Saúde Coparticipativo', true, 'Fretado + VT', false, 'Presencial Operacional', 3.6, 3.8, 'Ritmo acelerado por metas', 'Refeitório próprio no CD, ônibus fretado saindo da Praça da Bandeira e hora extra paga.', ['602 - Distrito Industrial', '706 - BR-316 Sul', '610 - Parque Sul'], '5586998203311', 'vagas@grupocarvalho.com.br', 'approved', '', [
      { title: 'Operador(a) de Empilhadeira', department: 'Logística', vacancies: 4, salaryGross: 2450, hourlyRate: 12.86, schedule: '6x1', weeklyHours: 44 },
      { title: 'Conferente Noturno', department: 'Expedição', vacancies: 2, salaryGross: 2250, hourlyRate: 11.81, schedule: '6x1', weeklyHours: 44 }
    ]),
    makeCompany('comp-04', 'Nordeste Hub Financeiro', '07.237.373/0001-20', 'Finanças & Serviços', 'NH', '#1D4ED8', 'Jóquei', 'Av. João XXIII, 2450', '64049-010', -5.0764, -42.7808, true, 2, 5200, 36, '5x2', 'rh_confirmed', false, '', false, '', true, 1380, true, 'Plano Nacional Ouro + Odonto', true, 'VT ou Vale-Combustível', true, 'Híbrido (2x presencial)', 4.5, 4.8, 'Estruturado e previsível', 'Excelente pacote de benefícios, jornada de 36h semanais e ambiente climatizado no Jóquei.', ['501 - São Cristóvão', '401 - Ininga', '505 - Zoobotânico'], '5586995118899', 'talentos@nordestehub.com.br', 'approved', '', [
      { title: 'Analista de Crédito Corporativo', department: 'Crédito', vacancies: 2, salaryGross: 5200, hourlyRate: 33.36, schedule: '5x2', weeklyHours: 36 }
    ]),
    makeCompany('comp-05', 'Atacadão Dirceu Comércio', '75.315.333/0001-09', 'Varejo Alimentar', 'AD', '#DC2626', 'Dirceu', 'Av. Joaquim Nelson, 3100', '64077-050', -5.1072, -42.7485, true, 8, 1680, 44, '6x1', 'collaborative_verified', false, '', true, '+10% Câmara Fria (setor açougue)', true, 280, false, 'Não possui plano médico', true, 'Vale-Transporte (desconto 6%)', false, '100% Presencial', 2.9, 3.2, 'Alto volume de clientes', 'Escala 6x1 com folgas rotativas. Bom acesso de ônibus na Av. Joaquim Nelson, porém salário próximo ao piso.', ['506 - Dirceu/Centro', '510 - Itararé', '702 - Sudeste'], '5586994127700', 'rh.dirceu@atacadaopi.com.br', 'approved', '', [
      { title: 'Operador(a) de Caixa', department: 'Frente de Loja', vacancies: 5, salaryGross: 1620, hourlyRate: 8.50, schedule: '6x1', weeklyHours: 44 },
      { title: 'Repositor(a) de Hortifruti', department: 'Loja', vacancies: 3, salaryGross: 1680, hourlyRate: 8.82, schedule: '6x1', weeklyHours: 44 }
    ]),
    makeCompany('comp-06', 'Clínica MedFátima Diagnósticos', '18.902.111/0001-40', 'Saúde & Exames', 'MF', '#0F4C81', 'Fátima', 'Av. Nossa Senhora de Fátima, 1180', '64048-180', -5.0725, -42.7905, true, 2, 3900, 40, '5x2', 'rh_confirmed', false, '', true, '+20% Insalubridade (Radiologia/Lab)', true, 750, true, 'Plano Saúde + Odonto', true, 'Vale-Transporte Integral', false, 'Presencial', 4.4, 4.6, 'Calmo e organizado', 'Sábados livres na maioria das áreas administrativas, clínica bem localizada na Zona Leste.', ['401 - Ininga', '402 - Fátima', '04 - Circular'], '5586999335544', 'rh@medfatima.com.br', 'approved', '', [
      { title: 'Biomédico(a) Analista Clínico', department: 'Laboratório', vacancies: 2, salaryGross: 3900, hourlyRate: 22.52, schedule: '5x2', weeklyHours: 40 }
    ]),
    makeCompany('comp-07', 'Teresina Solar Energia', '29.401.777/0001-03', 'Energia Renovável', 'TS', '#D97706', 'Zona Sul', 'Av. Pref. Wall Ferraz, 4420', '64019-600', -5.1268, -42.7942, true, 3, 2950, 44, '5x2', 'rh_confirmed', false, '', true, '+30% Periculosidade (Equipe Campo)', true, 600, true, 'Plano Saúde Regional', true, 'VT ou Auxílio Combustível', false, 'Presencial / Campo', 4.0, 4.1, 'Dinâmico, trabalho externo', 'Equipe técnica de instalação solar com EPI completo, periculosidade em dia e VA competitivo.', ['601 - Parque Piauí', '603 - Promorar', '612 - Zona Sul'], '5586998884411', 'gente@teresinasolar.com.br', 'approved', '', [
      { title: 'Técnico(a) Eletrotécnico Solar', department: 'Instalações', vacancies: 3, salaryGross: 2950, hourlyRate: 15.48, schedule: '5x2', weeklyHours: 44 }
    ]),
    makeCompany('comp-08', 'Piauí Call & CX Center', '21.554.332/0001-66', 'Atendimento & BPO', 'PC', '#DC2626', 'Centro', 'Av. Frei Serafim, 2110', '64001-020', -5.0884, -42.8045, true, 12, 1620, 36, '6x1', 'collaborative_verified', true, '+20% Turno Madrugada (22h-06h)', false, '', true, 350, true, 'Plano Básico após 90 dias', true, 'Vale-Transporte', false, 'Presencial', 3.1, 3.5, 'Metas rígidas de TMA', 'Boa porta de entrada para primeiro emprego com jornada de 6h/dia, mas alta cobrança por métricas.', ['04 - Circular', '05 - Circular', '501 - Centro', '202 - Norte'], '5586994440011', 'recrutamento@piauicx.com.br', 'approved', '', [
      { title: 'Agente de Atendimento N1 (Madrugada)', department: 'Operações', vacancies: 8, salaryGross: 1780, hourlyRate: 11.42, schedule: 'turno_madrugada', weeklyHours: 36 },
      { title: 'Operador(a) de Telemarketing Ativo', department: 'Vendas', vacancies: 4, salaryGross: 1520, hourlyRate: 9.75, schedule: '6x1', weeklyHours: 36 }
    ]),
    makeCompany('comp-09', 'Construtora Riverside PI', '11.330.220/0001-71', 'Engenharia & Construção', 'CR', '#0F4C81', 'Jóquei', 'Av. Raul Lopes, 1750', '64049-900', -5.0798, -42.7965, false, 0, 4200, 40, '5x2', 'rh_confirmed', false, '', false, '', true, 800, true, 'Plano Saúde + Seguro de Vida', true, 'Vale-Transporte', true, 'Híbrido (Engenharia/Projetos)', 4.3, 4.5, 'Exigente mas justo', 'Empresa mapeada no banco de consulta. Costuma abrir vagas semestrais para engenharia civil e orçamento.', ['401 - Ininga', '505 - Raul Lopes', '04 - Circular'], '5586999110022', 'rh@riversidepi.com.br', 'approved', '', []),
    makeCompany('comp-10', 'Pague Menos — Hub Logístico Sul', '06.626.253/0001-51', 'Farmacêutico & Logística', 'PM', '#D97706', 'Zona Sul', 'Av. Henry Wall de Carvalho, 5300', '64020-050', -5.1345, -42.7892, true, 5, 2380, 44, '6x1', 'collaborative_verified', true, '+20% Turno Noturno', false, '', true, 480, true, 'Convênio Farmácia + Plano Saúde', true, 'Vale-Transporte', false, 'Presencial', 3.8, 4.0, 'Organizado por turnos', 'Benefício de desconto em medicamentos muito elogiado pelos funcionários. Jornada 6x1.', ['602 - Distrito', '604 - Tabuleta', '706 - Sul'], '5586998776655', 'selecao.the@pmenos.com.br', 'approved', '', [
      { title: 'Auxiliar de Separação Farmacêutica', department: 'CD Sul', vacancies: 5, salaryGross: 2380, hourlyRate: 12.49, schedule: '6x1', weeklyHours: 44 }
    ]),
    makeCompany('comp-11', 'Instituto Educacional Ininga', '09.112.404/0001-88', 'Educação & Ensino', 'IE', '#0F4C81', 'Ininga', 'Av. Universitária, 790', '64049-494', -5.0615, -42.7938, false, 0, 3100, 40, '5x2', 'collaborative_verified', false, '', false, '', true, 550, true, 'Plano Saúde Coparticipação', true, 'Vale-Transporte', true, 'Híbrido Administrativo', 4.2, 4.4, 'Acadêmico e colaborativo', 'Apenas mapeada no momento. Excelente clima organizacional próximo à UFPI.', ['401 - UFPI/Centro', '404 - Ininga', '05 - Circular'], '5586999223344', 'dp@instituto.edu.br', 'approved', '', []),
    makeCompany('comp-12', 'Metalúrgica Industrial Sul PI', '15.774.210/0001-19', 'Indústria & Manufatura', 'MI', '#D97706', 'Distrito Industrial', 'Rua Projetada III, Lote 14 - Distrito Industrial', '64026-210', -5.1520, -42.7710, true, 4, 2850, 44, '6x1', 'collaborative_verified', true, '+20% Noturno', true, '+20% Insalubridade (Solda/Ruído)', true, 500, true, 'Plano Saúde Sesi/Regional', true, 'Fretado da Empresa', false, 'Presencial Fabril', 3.7, 3.6, 'Foco em segurança do trabalho', 'Fretado gratuito e adicional de insalubridade pago corretamente. Ambiente industrial.', ['602 - Distrito Industrial', '610 - Polo Industrial'], '5586994331122', 'rh@metalurgicapi.com.br', 'approved', '', [
      { title: 'Soldador(a) Industrial MIG/MAG', department: 'Produção', vacancies: 4, salaryGross: 2850, hourlyRate: 14.96, schedule: '6x1', weeklyHours: 44 }
    ]),
    makeCompany('comp-13', 'Fintech NordPay Piauí', '41.889.512/0001-02', 'Fintech & Pagamentos', 'NP', '#16A34A', 'Fátima', 'Rua Visconde da Parnaíba, 2600', '64049-570', -5.0702, -42.7851, true, 2, 5600, 40, '5x2', 'rh_confirmed', false, '', false, '', true, 1200, true, 'Plano Bradesco Saúde Nacional', true, 'Auxílio Transporte/Mobilidade', true, 'Home Office / Remoto Flexível', 4.8, 4.9, 'Autonomia e transparência', 'Maior valor/hora da região no setor de pagamentos, cultura horizontal e home office flexível.', ['401 - Ininga', '402 - Fátima', '501 - São Cristóvão'], '5586999667788', 'people@nordpay.com.br', 'approved', '', [
      { title: 'Product Designer Pleno', department: 'Produto', vacancies: 1, salaryGross: 5400, hourlyRate: 31.18, schedule: '5x2', weeklyHours: 40 },
      { title: 'Engenheiro(a) Backend Node/Go', department: 'Plataforma', vacancies: 1, salaryGross: 6200, hourlyRate: 35.80, schedule: '5x2', weeklyHours: 40 }
    ]),
    makeCompany('comp-14', 'Supermercado São Jorge Dirceu', '08.412.990/0001-33', 'Varejo Supermercadista', 'SJ', '#DC2626', 'Dirceu', 'Av. José Francisco de Almeida Neto, 1980', '64077-450', -5.1118, -42.7562, false, 0, 1650, 44, '6x1', 'collaborative_verified', false, '', false, '', true, 220, false, 'Sem plano de saúde', true, 'Vale-Transporte', false, 'Presencial', 3.0, 3.1, 'Movimento constante', 'Empresa apenas mapeada para referência salarial da Zona Sudeste.', ['506 - Dirceu', '507 - Renascença', '510 - Itararé'], '5586994558899', 'rh@saojorgedirceu.com.br', 'approved', '', []),
    makeCompany('comp-15', 'Águas de Teresina — Operações Centro', '27.143.654/0001-12', 'Saneamento & Infraestrutura', 'AT', '#0F4C81', 'Centro', 'Rua Areolino de Abreu, 1520', '64000-180', -5.0914, -42.8148, true, 3, 3750, 40, '5x2', 'rh_confirmed', false, '', true, '+20% Insalubridade (Operação)', true, 880, true, 'Plano Saúde + Participação Lucros', true, 'Vale-Transporte', false, 'Presencial / Operações', 4.2, 4.3, 'Corporativo estruturado', 'PPLR anual, VA forte e estabilidade contratual no Centro de Teresina.', ['04 - Circular', '104 - Centro', '601 - Sul/Centro'], '5586999771100', 'talentos@aguasdethe.com.br', 'approved', '', [
      { title: 'Técnico(a) em Saneamento', department: 'Redes', vacancies: 3, salaryGross: 3750, hourlyRate: 21.65, schedule: '5x2', weeklyHours: 40 }
    ])
  ];
}

function getSeedReviews() {
  const now = new Date().toISOString();
  return [
    { id: 'rev-01', companyId: 'comp-01', anonymousAlias: 'Trabalhador Anônimo #4821', roleTitle: 'Dev Full-Stack', salaryReported: 4800, leadershipRating: 4.7, structureRating: 4.8, paceRating: 'Equilibrado', comment: 'Transparência real nos salários e flexibilidade de horário para quem mora longe.', moderationStatus: 'approved', createdAt: now },
    { id: 'rev-02', companyId: 'comp-02', anonymousAlias: 'Trabalhador Anônimo #1904', roleTitle: 'Téc. Enfermagem', salaryReported: 3100, leadershipRating: 4.1, structureRating: 4.4, paceRating: 'Intenso', comment: 'Adicional noturno e insalubridade pagos corretamente no contracheque.', moderationStatus: 'approved', createdAt: now },
    { id: 'rev-03', companyId: 'comp-05', anonymousAlias: 'Trabalhador Anônimo #7732', roleTitle: 'Caixa', salaryReported: 1620, leadershipRating: 2.8, structureRating: 3.1, paceRating: 'Acelerado', comment: 'Escala 6x1 cansativa, mas transporte na porta na Av. Joaquim Nelson ajuda.', moderationStatus: 'approved', createdAt: now },
    { id: 'rev-04', companyId: 'comp-01', anonymousAlias: 'Trabalhador Anônimo #9910', roleTitle: 'Analista QA', salaryReported: 4100, leadershipRating: 4.5, structureRating: 4.6, paceRating: 'Equilibrado', comment: 'Avaliação enviada aguardando revisão da fila de 48h.', moderationStatus: 'pending_48h', geminiAudit: { passed: true, score: 97, flags: [], summary: 'Relato objetivo sem dados pessoais expostos.' }, createdAt: now }
  ];
}

function getSeedUsers() {
  const now = new Date().toISOString();
  const baseConsents = { gpsRealtime: false, storeResidenceAddress: true, shareResumeOnApply: true, proximityAlerts: true };
  return [
    {
      id: 'usr-hr-01',
      email: 'rh@techpiaui.com.br',
      passwordPlain: 'Empresa@2026',
      authProvider: 'email',
      role: 'company',
      companyId: 'comp-01',
      fullName: 'Marina Cavalcante (RH TechPiauí)',
      socialName: '',
      birthDate: '',
      age: 0,
      genderPronouns: '',
      phoneWhatsapp: '(86) 99912-4400',
      bio: 'Gerente de Gente & Cultura na TechPiauí Soluções Digitais.',
      avatarUrl: '',
      cep: '64049-650',
      street: 'Av. Homero Castelo Branco',
      number: '1420',
      neighborhood: 'Ininga',
      city: 'Teresina',
      state: 'PI',
      lat: -5.0668,
      lng: -42.7872,
      careerArea: 'Recursos Humanos',
      targetSalary: 5000,
      alertRadiusKm: 8,
      resumeName: '',
      resumeSummary: '',
      needsLocationOnboarding: false,
      termsAcceptedAt: now,
      lgpdAcceptedAt: now,
      consents: Object.assign({}, baseConsents)
    },
    {
      id: 'usr-cand-01',
      email: 'candidato@empregamap.com.br',
      passwordPlain: 'Candidato@2026',
      authProvider: 'email',
      role: 'candidate',
      companyId: '',
      fullName: 'Lucas Andrade',
      socialName: 'Lucas Andrade',
      birthDate: '1997-05-14',
      age: 29,
      genderPronouns: 'Ele/Dele',
      phoneWhatsapp: '(86) 99841-2290',
      bio: 'Analista de Suporte e Operações com 4 anos de experiência em sistemas ERP, atendimento e logística em Teresina.',
      avatarUrl: '',
      cep: '64049-510',
      street: 'Rua Jornalista Dondon',
      number: '640',
      neighborhood: 'Fátima',
      city: 'Teresina',
      state: 'PI',
      lat: -5.0756,
      lng: -42.7924,
      careerArea: 'Tecnologia & Operações',
      targetSalary: 2800,
      alertRadiusKm: 8,
      resumeName: 'Curriculo_Lucas_Andrade_2026.pdf',
      resumeSummary: 'Formado em Sistemas de Informação (UFPI). Experiência em suporte N2, SQL, Power BI e gestão de indicadores.',
      needsLocationOnboarding: false,
      termsAcceptedAt: now,
      lgpdAcceptedAt: now,
      consents: Object.assign({}, baseConsents)
    },
    {
      id: 'usr-admin-01',
      email: 'admin@empregamap.com.br',
      passwordPlain: 'Admin@2026',
      authProvider: 'email',
      role: 'admin',
      companyId: '',
      fullName: 'Rafael Moura (Moderador)',
      socialName: '',
      birthDate: '',
      age: 0,
      genderPronouns: '',
      phoneWhatsapp: '(86) 99400-1010',
      bio: 'Moderador de Integridade Salarial, Verificação 48h e DPO LGPD.',
      avatarUrl: '',
      cep: '64000-040',
      street: 'Av. Frei Serafim',
      number: '1800',
      neighborhood: 'Centro',
      city: 'Teresina',
      state: 'PI',
      lat: -5.0892,
      lng: -42.8016,
      careerArea: 'Moderação & LGPD',
      targetSalary: 4000,
      alertRadiusKm: 10,
      resumeName: '',
      resumeSummary: '',
      needsLocationOnboarding: false,
      termsAcceptedAt: now,
      lgpdAcceptedAt: now,
      consents: Object.assign({}, baseConsents)
    }
  ];
}

function getPendingModerationCompany() {
  return makeCompany('comp-16', 'Café & Bistrô Potycabana', '39.104.222/0001-80', 'Gastronomia & Eventos', 'CB', '#D97706', 'Fátima', 'Av. Raul Lopes, 980', '64048-100', -5.0835, -42.7978, true, 2, 2100, 44, '6x1', 'collaborative_verified', true, '+20% após 22h', false, '', true, 400, false, 'Sem plano de saúde', true, 'VT Integral', false, 'Presencial', 4.0, 4.2, 'Movimentado aos fins de semana', 'Aguardando validação final de 48h.', ['505 - Raul Lopes', '04 - Circular'], '5586998119900', 'contato@cafepoty.com.br', 'pending_48h', 'usr-hr-01', [
    { title: 'Barista / Atendente', department: 'Salão', vacancies: 2, salaryGross: 2100, hourlyRate: 11.02, schedule: '6x1', weeklyHours: 44 }
  ]);
}

module.exports = {
  getSeedCompanies,
  getSeedReviews,
  getSeedUsers,
  getPendingModerationCompany
};
