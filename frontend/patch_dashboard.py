import re

with open('frontend/src/pages/DashboardPage.jsx', 'r', encoding='utf-8') as f:
    content = f.read()

patch = """  return (
    <div className="app-shell">
      <div className="workspace-toolbar">
        <nav className="tab-strip">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={item.id === activeTab ? 'tab-button active' : 'tab-button'}
              onClick={() => startTransition(() => setActiveTab(item.id))}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="toolbar-actions">
          <button type="button" className="ghost-button" onClick={loadWorkspace}>
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
      </div>

      <main className="workspace-main">
        {message ? <div className="message-banner">{message}</div> : null}

        {loading ? (
          <div className="glass-panel loading-panel">Loading tender workspace...</div>
        ) : (
          <>
            {activeTab === 'create' && (
              <section className="form-panel">
                <div className="panel-heading">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h2 style={{ background: '#2E6DA4', color: 'white', padding: '10px 20px', borderRadius: '4px 4px 0 0', margin: '-24px -24px 20px -24px', fontSize: '1rem', fontWeight: '500' }}>
                      Submit a new file / tender <X size={16} style={{ float: 'right', cursor: 'pointer' }} />
                    </h2>
                  </div>
                </div>
                <form className="form-grid" onSubmit={(e) => { e.preventDefault(); submitTender('active'); }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
                    <div style={{ display: 'grid', gap: '16px' }}>
                      <label style={{ display: 'block', fontSize: '0.85rem' }}>
                        <span style={{ display: 'block', marginBottom: '6px' }}>Tender ID / Ref No</span>
                        <input
                          type="text"
                          required
                          value={form.reference_number}
                          onChange={(e) => updateForm('reference_number', e.target.value)}
                        />
                      </label>
                      <label style={{ display: 'block', fontSize: '0.85rem' }}>
                        <span style={{ display: 'block', marginBottom: '6px' }}>Tender Type</span>
                        <select>
                          <option>Open Tender</option>
                          <option>Restricted Tender</option>
                        </select>
                      </label>
                      <label style={{ display: 'block', fontSize: '0.85rem' }}>
                        <span style={{ display: 'block', marginBottom: '6px' }}>File Issue Date</span>
                        <input type="date" />
                      </label>
                    </div>
                    <div style={{ display: 'grid', gap: '16px' }}>
                      <label style={{ display: 'block', fontSize: '0.85rem' }}>
                        <span style={{ display: 'block', marginBottom: '6px' }}>Tender Name</span>
                        <input
                          type="text"
                          required
                          value={form.title}
                          onChange={(e) => updateForm('title', e.target.value)}
                        />
                      </label>
                      <label style={{ display: 'block', fontSize: '0.85rem' }}>
                        <span style={{ display: 'block', marginBottom: '6px' }}>Expected Amount</span>
                        <input type="number" />
                      </label>
                      <label style={{ display: 'block', fontSize: '0.85rem' }}>
                        <span style={{ display: 'block', marginBottom: '6px' }}>File Closing Time</span>
                        <input
                          type="datetime-local"
                          required
                          value={form.closing_at}
                          onChange={(e) => updateForm('closing_at', e.target.value)}
                        />
                      </label>
                    </div>
                  </div>
                  
                  <div style={{ marginTop: '24px' }}>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.85rem' }}>Tender Description</label>
                    <textarea
                      required
                      value={form.description}
                      onChange={(e) => updateForm('description', e.target.value)}
                    />
                  </div>

                  <div className="action-row" style={{ marginTop: '32px', justifyContent: 'flex-start' }}>
                    <button type="submit" className="primary-button" disabled={saving}>
                      Publish File / Tender
                    </button>
                  </div>
                </form>
              </section>
            )}

            {activeTab !== 'create' && (
              <section className="table-panel">
                <div className="table-filters" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <div className="search-input" style={{ width: '300px' }}>
                    <Search size={16} color="#6B7280" />
                    <input
                      type="text"
                      placeholder="Search tenders..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <button className="primary-button" onClick={() => setActiveTab('create')}>
                    <Plus size={16} /> Add a new File / Tender
                  </button>
                </div>
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr>
                        <th>File / Tender Ref No.</th>
                        <th>Title</th>
                        <th>Category</th>
                        <th>Expected Amount</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTenders.map((tender) => (
                        <tr key={tender.id}>
                          <td><strong>{tender.reference_number}</strong></td>
                          <td>{tender.title}</td>
                          <td>{tender.category}</td>
                          <td>$15,000</td>
                          <td>
                            <span style={{ backgroundColor: '#D1FAE5', color: '#065F46', padding: '4px 8px', borderRadius: '12px', fontSize: '0.75rem' }}>
                              {tender.status}
                            </span>
                          </td>
                          <td>
                            <button className="primary-button compact" onClick={() => openDetail(tender.id)} style={{ padding: '6px 12px', borderRadius: '16px', background: '#3D856C' }}>
                              Details
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default DashboardPage;
"""

new_content = re.sub(r'  return \([\s\S]*$', patch, content)

with open('frontend/src/pages/DashboardPage.jsx', 'w', encoding='utf-8') as f:
    f.write(new_content)
