package com.shovon.officetracker;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

public class PunchWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context c, AppWidgetManager am, int[] ids) { TimerStatus.widgets(c); }
    @Override
    public void onEnabled(Context c) { TimerStatus.widgets(c); }
}
