import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import ConfirmModal from '../components/ConfirmModal.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  createPaycheckPlan,
  deletePaycheckPlan,
  getPaycheckPlanById,
  getPaycheckPlans,
  getPaycheckPlanSuggestion,
  updatePaycheckPlan,
} from '../services/api.js';
import {
  formatCurrency,
  formatUtcDate,
  getLocalTodayDateString,
} from '../utils/formatters.js';

const OBJECT_ID_REGEX = /^[a-f0-9]{24}$/i;

function toCents(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Math.sign(num) * Number.EPSILON) * 100);
}

function fromCents(cents) {
  return Math.round(cents) / 100;
}

function formatInputAmount(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return String(fromCents(toCents(num)));
}

function mapSuggestionBills(bills) {
  if (!Array.isArray(bills)) return [];
  return bills.map((b) => ({
    ...b,
    billId: b.billId || b._id,
    amount: fromCents(toCents(b.amount)),
    selected: b.selected !== undefined ? Boolean(b.selected) : true,
  }));
}

function resolveBillsForSavedPlan(plan, suggestion) {
  if (Array.isArray(plan.reservedBills) && plan.reservedBills.length > 0) {
    const now = new Date();
    const todayStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const planDate = plan.payDate ? new Date(plan.payDate) : null;
    const isFutureOrTodayPlan =
      planDate &&
      !Number.isNaN(planDate.getTime()) &&
      Date.UTC(planDate.getUTCFullYear(), planDate.getUTCMonth(), planDate.getUTCDate()) >=
        todayStartMs;

    const liveById = new Map();
    if (isFutureOrTodayPlan && Array.isArray(suggestion?.reservedBills)) {
      for (const live of suggestion.reservedBills) {
        const key = String(live.billId || live._id || '');
        if (key) liveById.set(key, live);
      }
    }

    return plan.reservedBills.map((b, idx) => {
      const billIdKey = b.billId ? String(b.billId) : '';
      const liveMatch = billIdKey ? liveById.get(billIdKey) : null;
      const resolvedNextDue = b.nextDueDate || liveMatch?.nextDueDate || null;
      let computedOverdue = false;
      if (isFutureOrTodayPlan) {
        if (liveMatch && typeof liveMatch.isOverdue === 'boolean') {
          computedOverdue = liveMatch.isOverdue;
        } else if (resolvedNextDue) {
          const dueDateObj = new Date(resolvedNextDue);
          if (!Number.isNaN(dueDateObj.getTime())) {
            const dueMs = Date.UTC(
              dueDateObj.getUTCFullYear(),
              dueDateObj.getUTCMonth(),
              dueDateObj.getUTCDate(),
            );
            computedOverdue = dueMs < todayStartMs;
          }
        }
      }
      return {
        _id: String(b.billId || b._id || `saved-bill-${idx}`),
        billId: billIdKey || undefined,
        name: b.name || 'Bill',
        amount: fromCents(toCents(b.amount)),
        category: b.category || 'Bills',
        dueDate: liveMatch?.dueDate ?? b.dueDate,
        nextDueDate: resolvedNextDue,
        isOverdue: computedOverdue,
        selected: b.selected !== undefined ? Boolean(b.selected) : true,
      };
    });
  }

  const savedTotalCents = toCents(plan.reservedBillsTotal);
  const suggestedBills = mapSuggestionBills(suggestion?.reservedBills);

  if (savedTotalCents === 0) {
    return suggestedBills.map((b) => ({ ...b, selected: false }));
  }

  const suggestedTotalCents = suggestedBills.reduce((sum, b) => sum + toCents(b.amount), 0);
  if (suggestedBills.length > 0 && suggestedTotalCents === savedTotalCents) {
    return suggestedBills;
  }

  return [
    {
      _id: `saved-bills-total-${plan._id || 'legacy'}`,
      name: 'Saved Reserved Bills',
      amount: fromCents(savedTotalCents),
      category: 'Bills',
      dueDate: null,
      nextDueDate: null,
      isOverdue: false,
      selected: true,
    },
  ];
}

function PaycheckPlanner() {
  const navigate = useNavigate();
  const location = useLocation();
  const { logout } = useAuth();

  const [loading, setLoading] = useState(true);
  const [isRefreshingBills, setIsRefreshingBills] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [loadingPlanId, setLoadingPlanId] = useState('');
  const [deletingPlanId, setDeletingPlanId] = useState('');
  const [planToDelete, setPlanToDelete] = useState(null);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Editing / Saved Plan Hydration State
  const [editingPlanId, setEditingPlanId] = useState('');
  const [loadedPlanDate, setLoadedPlanDate] = useState('');
  const [actualNextPayDate, setActualNextPayDate] = useState('');
  const [isResetPreview, setIsResetPreview] = useState(false);

  // Form State (keep numeric inputs as raw strings during typing for smooth decimal entry)
  const [incomeId, setIncomeId] = useState('');
  const [paycheckAmount, setPaycheckAmount] = useState('');
  const [payDate, setPayDate] = useState(getLocalTodayDateString);
  const [coverageEnd, setCoverageEnd] = useState('');
  const [followingPayDate, setFollowingPayDate] = useState('');
  const [paySchedule, setPaySchedule] = useState('biweekly');
  const [reservedBills, setReservedBills] = useState([]);
  const [categoryAllocations, setCategoryAllocations] = useState([]);
  const [savingsAllocation, setSavingsAllocation] = useState('0');
  const [personalSpending, setPersonalSpending] = useState('0');
  const [notes, setNotes] = useState('');

  // History State
  const [savedPlans, setSavedPlans] = useState([]);
  const [newCategoryName, setNewCategoryName] = useState('');

  const initialPayDateRef = useRef('');
  const skipDateEffectForRef = useRef('');
  const hasLoadedInitialRef = useRef(false);

  const handleAuthOrError = useCallback(
    (err, fallbackMessage) => {
      if (err.status === 401) {
        logout();
        navigate('/', { replace: true });
        return;
      }
      setError(err.message || fallbackMessage);
    },
    [logout, navigate],
  );

  const applySuggestionDefaults = useCallback(
    (suggestion, { preserveEditingPlanId = false } = {}) => {
      const resolvedPayDate = suggestion.payDate
        ? String(suggestion.payDate).slice(0, 10)
        : getLocalTodayDateString();
      initialPayDateRef.current = resolvedPayDate;
      skipDateEffectForRef.current = resolvedPayDate;
      if (!preserveEditingPlanId) {
        setEditingPlanId('');
        setLoadedPlanDate('');
      }
      setIsResetPreview(preserveEditingPlanId);
      setIncomeId(suggestion.income?._id || '');
      setPaycheckAmount(formatInputAmount(suggestion.paycheckAmount ?? 0));
      setPayDate(resolvedPayDate);
      setCoverageEnd(suggestion.coverageEnd || '');
      setFollowingPayDate(suggestion.followingPayDate || '');
      setPaySchedule(suggestion.paySchedule || 'biweekly');
      setReservedBills(mapSuggestionBills(suggestion.reservedBills));
      setCategoryAllocations(
        Array.isArray(suggestion.categoryAllocations)
          ? suggestion.categoryAllocations.map((c) => ({
              name: c.name,
              amount: formatInputAmount(c.amount ?? 0),
            }))
          : [],
      );
      setSavingsAllocation(formatInputAmount(suggestion.savingsAllocation ?? 0));
      setPersonalSpending(formatInputAmount(suggestion.personalSpending ?? 0));
      setNotes('');
    },
    [],
  );

  const hydrateFromSavedPlan = useCallback((plan, suggestion) => {
    const planDateStr = plan.payDate
      ? String(plan.payDate).slice(0, 10)
      : getLocalTodayDateString();

    initialPayDateRef.current = planDateStr;
    skipDateEffectForRef.current = planDateStr;

    setEditingPlanId(plan._id || '');
    setLoadedPlanDate(planDateStr);
    setIsResetPreview(false);
    setIncomeId(plan.incomeId || suggestion?.income?._id || '');
    setPaycheckAmount(formatInputAmount(plan.paycheckAmount ?? 0));
    setPayDate(planDateStr);
    setCoverageEnd(suggestion?.coverageEnd || '');
    setFollowingPayDate(suggestion?.followingPayDate || '');
    if (suggestion?.paySchedule) {
      setPaySchedule(suggestion.paySchedule);
    }
    setReservedBills(resolveBillsForSavedPlan(plan, suggestion));
    setCategoryAllocations(
      Array.isArray(plan.categoryAllocations)
        ? plan.categoryAllocations.map((c) => ({
            name: c.name,
            amount: formatInputAmount(c.amount ?? 0),
          }))
        : [],
    );
    setSavingsAllocation(formatInputAmount(plan.savingsAllocation ?? 0));
    setPersonalSpending(formatInputAmount(plan.personalSpending ?? 0));
    setNotes(typeof plan.notes === 'string' ? plan.notes : '');
  }, []);

  const loadData = useCallback(
    async (isCancelled) => {
      const checkCancelled = typeof isCancelled === 'function' ? isCancelled : () => false;
      setError('');
      try {
        const [suggestion, plans] = await Promise.all([
          getPaycheckPlanSuggestion(),
          getPaycheckPlans(),
        ]);

        if (checkCancelled()) return;

        const planList = Array.isArray(plans) ? plans : [];
        setSavedPlans(planList);

        if (suggestion) {
          const resolvedPayDate = suggestion.payDate
            ? String(suggestion.payDate).slice(0, 10)
            : getLocalTodayDateString();
          setActualNextPayDate(resolvedPayDate);

          const matchedPlan =
            suggestion.existingPlan ||
            planList.find((p) => String(p.payDate || '').slice(0, 10) === resolvedPayDate);

          if (matchedPlan) {
            hydrateFromSavedPlan(matchedPlan, suggestion);
          } else {
            applySuggestionDefaults(suggestion);
          }
          hasLoadedInitialRef.current = true;
        }
      } catch (err) {
        if (checkCancelled()) return;
        handleAuthOrError(err, 'Unable to load paycheck planning data.');
      } finally {
        if (!checkCancelled()) {
          setLoading(false);
        }
      }
    },
    [applySuggestionDefaults, handleAuthOrError, hydrateFromSavedPlan],
  );

  useEffect(() => {
    let cancelled = false;
    hasLoadedInitialRef.current = false;
    loadData(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadData, location.key, location.pathname]);

  // Re-query suggestion / existing plan when user manually changes Paycheck Date
  useEffect(() => {
    if (!hasLoadedInitialRef.current) return;
    if (!payDate) return;

    if (skipDateEffectForRef.current === payDate) {
      skipDateEffectForRef.current = '';
      return;
    }

    if (payDate === initialPayDateRef.current) return;

    let cancelled = false;
    setIsRefreshingBills(true);
    setError('');

    getPaycheckPlanSuggestion(payDate)
      .then((suggestion) => {
        if (cancelled || !suggestion) return;
        initialPayDateRef.current = payDate;

        // If editing an explicitly opened saved plan, preserve its allocations and only update coverage dates
        if (editingPlanId) {
          setCoverageEnd(suggestion.coverageEnd || '');
          setFollowingPayDate(suggestion.followingPayDate || '');
          return;
        }

        if (suggestion.existingPlan) {
          hydrateFromSavedPlan(suggestion.existingPlan, suggestion);
        } else {
          setCoverageEnd(suggestion.coverageEnd || '');
          setFollowingPayDate(suggestion.followingPayDate || '');
          setReservedBills(mapSuggestionBills(suggestion.reservedBills));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        handleAuthOrError(err, 'Unable to refresh bills for the selected paycheck date.');
      })
      .finally(() => {
        if (!cancelled) {
          setIsRefreshingBills(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [payDate, editingPlanId, handleAuthOrError, hydrateFromSavedPlan]);

  // Integer-cent Calculations (zero floating-point drift)
  const paycheckCents = toCents(paycheckAmount);

  const reservedBillsCents = useMemo(() => {
    return reservedBills
      .filter((b) => b.selected)
      .reduce((sum, b) => sum + toCents(b.amount), 0);
  }, [reservedBills]);

  const categoriesCents = useMemo(() => {
    return categoryAllocations.reduce((sum, c) => sum + toCents(c.amount), 0);
  }, [categoryAllocations]);

  const savingsCents = toCents(savingsAllocation);
  const personalSpendingCents = toCents(personalSpending);

  const totalCommittedCents =
    reservedBillsCents + categoriesCents + savingsCents + personalSpendingCents;
  const remainingUnallocatedCents = paycheckCents - totalCommittedCents;

  const reservedBillsTotal = fromCents(reservedBillsCents);
  const categoriesTotal = fromCents(categoriesCents);
  const remainingUnallocated = fromCents(remainingUnallocatedCents);

  // Handlers
  const handleToggleBill = (billId) => {
    setReservedBills((prev) =>
      prev.map((b) => (b._id === billId ? { ...b, selected: !b.selected } : b)),
    );
  };

  const handleCategoryChange = (index, value) => {
    // Keep raw string during typing so decimals like "37." or "37.50" work smoothly
    setCategoryAllocations((prev) =>
      prev.map((cat, i) => (i === index ? { ...cat, amount: value } : cat)),
    );
  };

  const handleQuickAdjustCategory = (index, deltaDollars) => {
    const deltaCents = toCents(deltaDollars);
    setCategoryAllocations((prev) =>
      prev.map((cat, i) => {
        if (i !== index) return cat;
        const nextCents = Math.max(0, toCents(cat.amount) + deltaCents);
        return { ...cat, amount: String(fromCents(nextCents)) };
      }),
    );
  };

  const handleQuickAdjustSavings = (deltaDollars) => {
    const deltaCents = toCents(deltaDollars);
    setSavingsAllocation((prev) => String(fromCents(Math.max(0, toCents(prev) + deltaCents))));
  };

  const handleQuickAdjustPersonal = (deltaDollars) => {
    const deltaCents = toCents(deltaDollars);
    setPersonalSpending((prev) => String(fromCents(Math.max(0, toCents(prev) + deltaCents))));
  };

  const handleAddCustomCategory = (e) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    setCategoryAllocations((prev) => [...prev, { name: trimmed, amount: '0' }]);
    setNewCategoryName('');
  };

  const handleRemoveCategory = (index) => {
    setCategoryAllocations((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAutoBalance = () => {
    if (remainingUnallocatedCents > 0) {
      setPersonalSpending((prev) =>
        String(fromCents(toCents(prev) + remainingUnallocatedCents)),
      );
    }
  };

  const handleOpenSavedPlan = async (plan) => {
    setError('');
    setSuccessMessage('');
    setLoadingPlanId(plan._id);
    try {
      const planDateStr = plan.payDate ? String(plan.payDate).slice(0, 10) : '';
      const [freshPlan, suggestion] = await Promise.all([
        getPaycheckPlanById(plan._id),
        planDateStr ? getPaycheckPlanSuggestion(planDateStr).catch(() => null) : Promise.resolve(null),
      ]);
      hydrateFromSavedPlan(freshPlan || plan, suggestion);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      handleAuthOrError(err, 'Could not open saved paycheck plan.');
    } finally {
      setLoadingPlanId('');
    }
  };

  const handleResetToSuggested = async () => {
    setError('');
    setSuccessMessage('');
    setIsRefreshingBills(true);
    try {
      const suggestion = await getPaycheckPlanSuggestion(payDate || undefined);
      if (suggestion) {
        const keepEditing = Boolean(editingPlanId);
        applySuggestionDefaults(suggestion, { preserveEditingPlanId: keepEditing });
        setSuccessMessage(
          keepEditing
            ? 'Preview reset — click "Update Saved Paycheck Plan" below to apply these defaults.'
            : 'Reset form to suggested defaults. Click Save to store changes.',
        );
      }
    } catch (err) {
      handleAuthOrError(err, 'Could not load suggested defaults.');
    } finally {
      setIsRefreshingBills(false);
    }
  };

  const handleSubmitPlan = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMessage('');

    if (paycheckCents <= 0) {
      setError('Please enter a valid paycheck amount greater than $0.');
      return;
    }

    if (
      savingsCents < 0 ||
      personalSpendingCents < 0 ||
      categoryAllocations.some((c) => toCents(c.amount) < 0)
    ) {
      setError('Allocation amounts cannot be negative.');
      return;
    }

    if (remainingUnallocatedCents < 0) {
      setError(
        'Total allocations exceed your paycheck. Please reduce allocations so you are not over-budget.',
      );
      return;
    }

    const payload = {
      incomeId: incomeId || undefined,
      payDate,
      paycheckAmount: fromCents(paycheckCents),
      reservedBillsTotal: fromCents(reservedBillsCents),
      reservedBills: reservedBills.map((b) => {
        const candidateId = b.billId || b._id;
        return {
          ...(candidateId && OBJECT_ID_REGEX.test(String(candidateId))
            ? { billId: String(candidateId) }
            : {}),
          name: b.name,
          amount: fromCents(toCents(b.amount)),
          ...(b.category ? { category: b.category } : {}),
          ...(Number.isInteger(Number(b.dueDate)) && Number(b.dueDate) >= 1 && Number(b.dueDate) <= 31
            ? { dueDate: Number(b.dueDate) }
            : {}),
          ...(b.nextDueDate ? { nextDueDate: b.nextDueDate } : {}),
          selected: Boolean(b.selected),
        };
      }),
      categoryAllocations: categoryAllocations.map((c) => ({
        name: c.name,
        amount: fromCents(toCents(c.amount)),
      })),
      savingsAllocation: fromCents(savingsCents),
      personalSpending: fromCents(personalSpendingCents),
      remainingUnallocated: fromCents(remainingUnallocatedCents),
      notes: notes.trim(),
    };

    setIsSaving(true);
    try {
      const saved = editingPlanId
        ? await updatePaycheckPlan(editingPlanId, payload)
        : await createPaycheckPlan(payload);

      const savedDateStr = saved?.payDate ? String(saved.payDate).slice(0, 10) : payDate;
      if (saved?._id) {
        setEditingPlanId(saved._id);
        setLoadedPlanDate(savedDateStr);
        initialPayDateRef.current = savedDateStr;
      }
      setIsResetPreview(false);

      setSuccessMessage(
        editingPlanId
          ? '✓ Saved paycheck plan updated! Every dollar has a purpose.'
          : '✓ Paycheck Plan saved successfully! Every dollar has a purpose.',
      );
      const plans = await getPaycheckPlans();
      setSavedPlans(Array.isArray(plans) ? plans : []);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      handleAuthOrError(err, 'Could not save paycheck plan.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDeletePlan = async () => {
    if (!planToDelete) return;
    const planId = planToDelete._id;
    setError('');
    setSuccessMessage('');
    setDeletingPlanId(planId);
    try {
      await deletePaycheckPlan(planId);
      setSavedPlans((prev) => prev.filter((p) => p._id !== planId));
      if (editingPlanId === planId) {
        setEditingPlanId('');
        setLoadedPlanDate('');
      }
      setPlanToDelete(null);
      setSuccessMessage('Paycheck plan removed.');
    } catch (err) {
      handleAuthOrError(err, 'Could not delete paycheck plan.');
    } finally {
      setDeletingPlanId('');
    }
  };

  const isOverAllocated = remainingUnallocatedCents < 0;
  const isPerfect = remainingUnallocatedCents === 0;
  const excludedBills = useMemo(
    () => reservedBills.filter((b) => !b.selected),
    [reservedBills],
  );
  const excludedBillsTotal = useMemo(
    () => fromCents(excludedBills.reduce((sum, b) => sum + toCents(b.amount), 0)),
    [excludedBills],
  );

  return (
    <section className="dashboard-shell">
      <header className="dashboard-topbar">
        <div>
          <span className="brand-eyebrow">Guided Budgeting</span>
          <h1 className="card-title">Plan My Paycheck</h1>
          <p className="dashboard-headline">
            Give every dollar a job before it arrives so you know exactly what is safe to spend.
          </p>
          <p className="card-subtitle">
            Pay schedule: <strong style={{ textTransform: 'capitalize' }}>{paySchedule}</strong> • Plan Pay Date:{' '}
            <strong>{formatUtcDate(payDate)}</strong>
            {actualNextPayDate && actualNextPayDate !== payDate && (
              <>
                {' '}• Next Upcoming Payday: <strong>{formatUtcDate(actualNextPayDate)}</strong>
              </>
            )}
          </p>
        </div>

        <div className="topbar-actions">
          <Link className="btn-secondary" to="/dashboard">
            Back to Dashboard
          </Link>
        </div>
      </header>

      {error && <div className="alert-error">{error}</div>}
      {successMessage && <div className="alert-success">{successMessage}</div>}

      {/* Saved Plan Loaded / Edit Mode Banner */}
      {editingPlanId && (
        <div className="plan-paycheck-banner" role="status">
          <div>
            <strong style={{ fontSize: '0.98rem', color: 'var(--text-primary)' }}>
              {isResetPreview
                ? `Preview reset for ${formatUtcDate(loadedPlanDate || payDate)} — click Update Saved Paycheck Plan to apply`
                : `✎ Editing Saved Plan for ${formatUtcDate(loadedPlanDate || payDate)}`}
            </strong>
            <p className="card-subtitle" style={{ fontSize: '0.85rem', marginTop: '0.15rem' }}>
              {isResetPreview
                ? 'Suggested defaults are loaded as a preview. Your saved plan will not change until you click Update below.'
                : 'Your saved allocations are loaded below. Adjust any amount or note and click Update to save changes.'}
            </p>
          </div>
          <button
            type="button"
            className="btn-secondary btn-compact"
            onClick={handleResetToSuggested}
            disabled={isRefreshingBills || isSaving}
          >
            Reset to Suggested
          </button>
        </div>
      )}

      {/* Real-time Allocation Banner */}
      <div className={`planner-summary-banner ${isOverAllocated ? 'is-over' : isPerfect ? 'is-balanced' : 'is-buffer'}`}>
        <div className="planner-summary-main">
          <span className="planner-summary-label">
            {isOverAllocated
              ? '⚠️ Over-allocated'
              : isPerfect
                ? '✓ Every dollar accounted for'
                : 'Safe Buffer / Left to Allocate'}
          </span>
          <strong className="planner-summary-value">
            {formatCurrency(remainingUnallocated)}
          </strong>
          <span className="planner-summary-hint">
            {isOverAllocated
              ? 'Allocations exceed your paycheck amount. Please reduce spending or savings.'
              : isPerfect
                ? excludedBills.length > 0
                  ? '$0 unassigned, but excluded unpaid bills below are not covered by this check.'
                  : 'Zero-based perfection: $0 unassigned.'
                : 'Unassigned buffer for unexpected needs or extra personal spending.'}
          </span>
        </div>

        {remainingUnallocatedCents > 0 && (
          <button type="button" className="btn-secondary btn-compact" onClick={handleAutoBalance}>
            Add Buffer to Personal Spending
          </button>
        )}
      </div>

      {/* Warning when unpaid bills due in this period are unchecked */}
      {excludedBills.length > 0 && (
        <div className="alert-warning" role="alert">
          <strong>
            ⚠️ Note: {excludedBills.length} unpaid {excludedBills.length === 1 ? 'bill' : 'bills'} totaling{' '}
            {formatCurrency(excludedBillsTotal)} {excludedBills.length === 1 ? 'is' : 'are'} excluded from this
            paycheck plan.
          </strong>{' '}
          Re-check {excludedBills.length === 1 ? 'it' : 'them'} in Step 2 if this paycheck needs to cover{' '}
          {excludedBills.length === 1 ? 'that obligation' : 'those obligations'}.
        </div>
      )}

      <div className="planner-layout-grid">
        <form className="form-stack" onSubmit={handleSubmitPlan}>
          {/* STEP 1: Confirm Paycheck */}
          <section className="panel-card">
            <header className="panel-header">
              <span className="step-pill is-active" style={{ width: 'fit-content', marginBottom: '0.5rem' }}>
                Step 1 of 4
              </span>
              <h2 className="panel-title">Confirm Your Paycheck</h2>
              <p className="panel-subtitle">
                Verify the paycheck amount and arrival date you are planning for.
              </p>
            </header>

            <div className="schedule-grid">
              <div className="field-group">
                <label className="field-label" htmlFor="plan-paycheck-amount">
                  Paycheck Amount ($)
                </label>
                <input
                  id="plan-paycheck-amount"
                  className="field-input"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={paycheckAmount}
                  onChange={(e) => setPaycheckAmount(e.target.value)}
                  required
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="plan-paycheck-date">
                  Paycheck Date
                </label>
                <input
                  id="plan-paycheck-date"
                  className="field-input"
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  required
                />
              </div>
            </div>
          </section>

          {/* STEP 2: Reserve Upcoming Bills */}
          <section className="panel-card">
            <header className="panel-header">
              <div className="planner-step-header">
                <div className="planner-step-header-copy">
                  <span className="step-pill is-active" style={{ width: 'fit-content', marginBottom: '0.5rem' }}>
                    Step 2 of 4
                  </span>
                  <h2 className="panel-title">Reserve Upcoming Bills ({reservedBills.length})</h2>
                  <p className="panel-subtitle">
                    {coverageEnd
                      ? `Covering bills due through ${formatUtcDate(coverageEnd)}${followingPayDate ? ` (before your ${formatUtcDate(followingPayDate)} paycheck)` : ''}.`
                      : 'Bills due during this paycheck period are pre-selected to protect essential payments.'}
                  </p>
                </div>
                <strong className="metric-value planner-step-total">
                  {formatCurrency(reservedBillsTotal)}
                </strong>
              </div>
            </header>

            {loading || isRefreshingBills ? (
              <div className="empty-state">Finding upcoming bills...</div>
            ) : reservedBills.length === 0 ? (
              <div className="empty-state">
                <p>
                  {coverageEnd
                    ? `No unpaid bills due through ${formatUtcDate(coverageEnd)}! $0 needed for bills from this check.`
                    : 'No unpaid bills due for this pay period! $0 needed for bills from this check.'}
                </p>
              </div>
            ) : (
              <ul className="transaction-list">
                {reservedBills.map((bill) => (
                  <li
                    key={bill._id}
                    className={`transaction-item bill-item ${bill.selected ? 'is-reserved' : 'is-unreserved'}`}
                    style={{ cursor: 'pointer' }}
                    onClick={() => handleToggleBill(bill._id)}
                  >
                    <div className="planner-bill-main">
                      <input
                        type="checkbox"
                        checked={bill.selected}
                        onChange={() => {}}
                        aria-label={`Reserve ${bill.name}`}
                        style={{ width: '1.1rem', height: '1.1rem', cursor: 'pointer', flexShrink: 0 }}
                      />
                      <div className="transaction-main">
                        <div className="transaction-title">
                          {bill.name}
                          {bill.isOverdue && (
                            <span className="badge-overdue" style={{ marginLeft: '0.5rem' }}>
                              Overdue
                            </span>
                          )}
                        </div>
                        <div className="transaction-meta">
                          <span className="category-tag">{bill.category}</span>
                          {(bill.nextDueDate || bill.dueDate) && (
                            <span>
                              Due {bill.nextDueDate ? formatUtcDate(bill.nextDueDate) : `day ${bill.dueDate}`}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <strong className="transaction-amount">{formatCurrency(bill.amount)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* STEP 3: Everyday Categories */}
          <section className="panel-card">
            <header className="panel-header">
              <div className="planner-step-header">
                <div className="planner-step-header-copy">
                  <span className="step-pill is-active" style={{ width: 'fit-content', marginBottom: '0.5rem' }}>
                    Step 3 of 4
                  </span>
                  <h2 className="panel-title">Everyday Spending Categories</h2>
                  <p className="panel-subtitle">
                    Allocated per paycheck based on your planned monthly category budgets.
                  </p>
                </div>
                <strong className="metric-value planner-step-total">
                  {formatCurrency(categoriesTotal)}
                </strong>
              </div>
            </header>

            <div className="budget-category-list">
              {categoryAllocations.map((cat, idx) => (
                <div key={idx} className="budget-category-card">
                  <div className="budget-category-info">
                    <label className="budget-category-name">{cat.name}</label>
                    <span className="text-muted" style={{ fontSize: '0.8rem' }}>
                      Planned for this paycheck
                    </span>
                  </div>

                  <div className="planner-category-controls">
                    <button
                      type="button"
                      className="btn-quick-adjust"
                      onClick={() => handleQuickAdjustCategory(idx, -10)}
                      title="Decrease by $10"
                    >
                      -$10
                    </button>
                    <div className="currency-field">
                      <span className="currency-symbol">$</span>
                      <input
                        className="field-input budget-amount-input"
                        type="number"
                        min="0"
                        step="0.01"
                        value={cat.amount}
                        onChange={(e) => handleCategoryChange(idx, e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      className="btn-quick-adjust"
                      onClick={() => handleQuickAdjustCategory(idx, 10)}
                      title="Increase by $10"
                    >
                      +$10
                    </button>
                    <button
                      type="button"
                      className="btn-remove-category"
                      onClick={() => handleRemoveCategory(idx)}
                      title="Remove category"
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="planner-add-category-row">
              <input
                className="field-input"
                type="text"
                placeholder="Add custom category (e.g. Pet Care, Dining)"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
              />
              <button type="button" className="btn-secondary" onClick={handleAddCustomCategory}>
                + Add
              </button>
            </div>
          </section>

          {/* STEP 4: Savings, Personal Spending & Notes */}
          <section className="panel-card">
            <header className="panel-header">
              <span className="step-pill is-active" style={{ width: 'fit-content', marginBottom: '0.5rem' }}>
                Step 4 of 4
              </span>
              <h2 className="panel-title">Savings &amp; Personal Spending</h2>
              <p className="panel-subtitle">
                Set aside money for your future and decide what is completely safe for guilt-free spending.
              </p>
            </header>

            <div className="schedule-grid">
              <div className="field-group">
                <label className="field-label" htmlFor="plan-savings-alloc">
                  Savings Goals Allocation ($)
                </label>
                <div className="currency-field">
                  <span className="currency-symbol">$</span>
                  <input
                    id="plan-savings-alloc"
                    className="field-input"
                    type="number"
                    min="0"
                    step="0.01"
                    value={savingsAllocation}
                    onChange={(e) => setSavingsAllocation(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.35rem' }}>
                  <button
                    type="button"
                    className="btn-quick-adjust"
                    onClick={() => handleQuickAdjustSavings(25)}
                  >
                    +$25
                  </button>
                  <button
                    type="button"
                    className="btn-quick-adjust"
                    onClick={() => handleQuickAdjustSavings(50)}
                  >
                    +$50
                  </button>
                </div>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="plan-personal-spending">
                  Personal Spending / Guilt-Free Fun ($)
                </label>
                <div className="currency-field">
                  <span className="currency-symbol">$</span>
                  <input
                    id="plan-personal-spending"
                    className="field-input"
                    type="number"
                    min="0"
                    step="0.01"
                    value={personalSpending}
                    onChange={(e) => setPersonalSpending(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.35rem' }}>
                  <button
                    type="button"
                    className="btn-quick-adjust"
                    onClick={() => handleQuickAdjustPersonal(25)}
                  >
                    +$25
                  </button>
                  <button
                    type="button"
                    className="btn-quick-adjust"
                    onClick={() => handleQuickAdjustPersonal(50)}
                  >
                    +$50
                  </button>
                </div>
              </div>
            </div>

            <div className="field-group" style={{ marginTop: '1rem' }}>
              <label className="field-label" htmlFor="plan-notes">
                Notes (optional)
              </label>
              <input
                id="plan-notes"
                className="field-input"
                type="text"
                placeholder="e.g., Extra groceries for school trip, set aside birthday gift money"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </section>

          {/* Action Row */}
          <div className="action-row" style={{ marginTop: '0.5rem' }}>
            <button
              type="submit"
              className="btn-primary"
              style={{ width: '100%', padding: '0.9rem', fontSize: '1.05rem' }}
              disabled={isSaving || isOverAllocated}
            >
              {isSaving
                ? 'Saving Plan...'
                : isOverAllocated
                  ? '⚠️ Adjust Plan (Over-allocated)'
                  : editingPlanId
                    ? '✓ Update Saved Paycheck Plan'
                    : '✓ Save & Finalize Paycheck Plan'}
            </button>
          </div>
        </form>

        {/* Previous Saved Plans Sidebar / Review */}
        <aside className="panel-card" style={{ height: 'fit-content' }}>
          <header className="panel-header">
            <h2 className="panel-title">Saved Paycheck Plans ({savedPlans.length})</h2>
            <p className="panel-subtitle">Review or reopen any previous paycheck allocation.</p>
          </header>

          {savedPlans.length === 0 ? (
            <div className="empty-state">
              <p>No saved plans yet. Finalize the plan on the left to save your first paycheck allocation!</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {savedPlans.map((plan) => {
                const isActive = editingPlanId === plan._id;
                const planCategoriesTotal = fromCents(
                  (plan.categoryAllocations || []).reduce((s, c) => s + toCents(c.amount), 0),
                );

                return (
                  <article
                    key={plan._id}
                    className="surface-panel"
                    style={{
                      padding: '0.9rem',
                      borderColor: isActive ? 'var(--accent-blue)' : undefined,
                      boxShadow: isActive ? '0 0 0 1px var(--accent-blue)' : undefined,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem', gap: '0.5rem' }}>
                      <strong>
                        {formatUtcDate(plan.payDate)}
                        {isActive && (
                          <span
                            className="category-tag"
                            style={{ marginLeft: '0.4rem', fontSize: '0.7rem' }}
                          >
                            Editing
                          </span>
                        )}
                      </strong>
                      <span className="badge-success">{formatCurrency(plan.paycheckAmount)}</span>
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                      <div>Reserved Bills: {formatCurrency(plan.reservedBillsTotal)}</div>
                      <div>Categories: {formatCurrency(planCategoriesTotal)}</div>
                      <div>Savings: {formatCurrency(plan.savingsAllocation)}</div>
                      <div>Personal Fun: {formatCurrency(plan.personalSpending)}</div>
                      {plan.remainingUnallocated !== 0 && (
                        <div>Buffer: {formatCurrency(plan.remainingUnallocated)}</div>
                      )}
                      {plan.notes && (
                        <div style={{ color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                          Note: {plan.notes}
                        </div>
                      )}
                    </div>
                    <div className="bill-actions" style={{ marginTop: '0.65rem' }}>
                      <button
                        type="button"
                        className="btn-secondary btn-compact"
                        style={{ flex: 1, minHeight: '34px', padding: '0.3rem 0.65rem', fontSize: '0.8rem' }}
                        onClick={() => handleOpenSavedPlan(plan)}
                        disabled={loadingPlanId === plan._id || deletingPlanId === plan._id}
                      >
                        {loadingPlanId === plan._id
                          ? 'Loading...'
                          : isActive
                            ? 'Reload Plan'
                            : 'Review / Edit'}
                      </button>
                      <button
                        type="button"
                        className="btn-delete"
                        style={{ minHeight: '34px', padding: '0.3rem 0.65rem', fontSize: '0.8rem' }}
                        onClick={() => setPlanToDelete(plan)}
                        disabled={deletingPlanId === plan._id}
                        aria-label={`Delete plan for ${formatUtcDate(plan.payDate)}`}
                      >
                        {deletingPlanId === plan._id ? '...' : 'Delete'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      <ConfirmModal
        isOpen={Boolean(planToDelete)}
        title="Delete Paycheck Plan?"
        message={
          planToDelete
            ? `Are you sure you want to delete your saved paycheck plan for ${formatUtcDate(planToDelete.payDate)} (${formatCurrency(planToDelete.paycheckAmount)})?`
            : ''
        }
        details="This removes the saved allocation snapshot permanently and cannot be undone."
        confirmLabel="Delete Plan"
        isLoading={Boolean(deletingPlanId)}
        onConfirm={handleConfirmDeletePlan}
        onCancel={() => setPlanToDelete(null)}
      />
    </section>
  );
}

export default PaycheckPlanner;
