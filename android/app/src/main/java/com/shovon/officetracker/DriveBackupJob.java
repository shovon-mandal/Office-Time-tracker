package com.shovon.officetracker;

import android.app.job.JobParameters;
import android.app.job.JobService;

import java.io.IOException;

/** Sends the daily backup to Google Drive in the background, once there is internet. */
public class DriveBackupJob extends JobService {
    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                boolean again = false;
                try {
                    DriveBackup.run(getApplicationContext(), null);
                } catch (IOException e) {
                    again = true;
                } catch (Exception ignored) { // shown in Settings; tried again at the next daily time
                }
                jobFinished(params, again);
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return true; }
}
